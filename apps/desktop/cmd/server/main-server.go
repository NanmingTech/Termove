// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	_ "net/http/pprof"
	"os"
	"runtime"
	"sync"
	"time"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/aiusechat"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/authkey"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/blockcontroller"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/blocklogger"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/filebackup"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/filestore"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/jobcontroller"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/panichandler"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/conncontroller"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/fileshare/wshfs"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/secretstore"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/service"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/telemetry"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/telemetry/telemetrydata"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/util/envutil"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/util/shellutil"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/util/sigutil"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/util/utilfn"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wavebase"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/waveobj"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wcloud"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wconfig"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wcore"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/web"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wps"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc/wshclient"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc/wshremote"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc/wshserver"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshutil"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wslconn"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wstore"
	"github.com/NanmingTech/Termove/protocols/sessionhost/migration"
	"github.com/joho/godotenv"
)

// these are set at build time
var TermoveVersion = "0.0.0"
var BuildTime = "0"

const InitialTelemetryWait = 30 * time.Second
const TelemetryTick = 2 * time.Minute
const TelemetryInterval = 5 * time.Minute
const TelemetryInitialCountsWait = 30 * time.Second
const TelemetryCountsInterval = 1 * time.Hour
const BackupCleanupTick = 2 * time.Minute
const BackupCleanupInterval = 4 * time.Hour
const InitialDiagnosticWait = 5 * time.Minute
const DiagnosticTick = 10 * time.Minute

var shutdownOnce sync.Once

func init() {
	envFilePath := os.Getenv("TERMOVE_ENVFILE")
	if envFilePath != "" {
		log.Printf("applying env file: %s\n", envFilePath)
		_ = godotenv.Load(envFilePath)
	}
}

func doShutdown(reason string) {
	shutdownOnce.Do(func() {
		log.Printf("shutting down: %s\n", reason)
		ctx, cancelFn := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancelFn()
		go blockcontroller.StopAllBlockControllersForShutdown()
		wshfs.CleanupStagedUploads(ctx)
		shutdownActivityUpdate()
		sendTelemetryWrapper()
		// TODO deal with flush in progress
		clearTempFiles()
		filestore.WFS.FlushCache(ctx)
		watcher := wconfig.GetWatcher()
		if watcher != nil {
			watcher.Close()
		}
		time.Sleep(500 * time.Millisecond)
		log.Printf("shutdown complete\n")
		os.Exit(0)
	})
}

// watch stdin, kill server if stdin is closed
func stdinReadWatch() {
	defer func() {
		panichandler.PanicHandler("stdinReadWatch", recover())
	}()
	buf := make([]byte, 1024)
	for {
		_, err := os.Stdin.Read(buf)
		if err != nil {
			doShutdown(fmt.Sprintf("stdin closed/error (%v)", err))
			break
		}
	}
}

func startConfigWatcher() {
	watcher := wconfig.GetWatcher()
	if watcher != nil {
		watcher.Start()
	}
}

func telemetryLoop() {
	defer func() {
		panichandler.PanicHandler("telemetryLoop", recover())
	}()
	var nextSend int64
	time.Sleep(InitialTelemetryWait)
	for {
		if time.Now().Unix() > nextSend {
			nextSend = time.Now().Add(TelemetryInterval).Unix()
			sendTelemetryWrapper()
		}
		time.Sleep(TelemetryTick)
	}
}

func setupTelemetryConfigHandler() {
	watcher := wconfig.GetWatcher()
	if watcher == nil {
		return
	}
	clearDisabled := func(config wconfig.FullConfigType) {
		if !config.Settings.TelemetryEnabled {
			_ = telemetry.ClearUsage(context.Background())
		}
	}
	clearDisabled(watcher.GetFullConfig())
	watcher.RegisterUpdateHandler(clearDisabled)
}

func backupCleanupLoop() {
	defer func() {
		panichandler.PanicHandler("backupCleanupLoop", recover())
	}()
	var nextCleanup int64
	for {
		if time.Now().Unix() > nextCleanup {
			nextCleanup = time.Now().Add(BackupCleanupInterval).Unix()
			err := filebackup.CleanupOldBackups()
			if err != nil {
				log.Printf("error cleaning up old backups: %v\n", err)
			}
		}
		time.Sleep(BackupCleanupTick)
	}
}

func panicTelemetryHandler(panicName string) {
	activity := wshrpc.ActivityUpdate{NumPanics: 1}
	err := telemetry.UpdateActivity(context.Background(), activity)
	if err != nil {
		log.Printf("error updating activity (panicTelemetryHandler): %v\n", err)
	}
	telemetry.RecordTEvent(context.Background(), telemetrydata.MakeTEvent("debug:panic", telemetrydata.TEventProps{
		PanicType: panicName,
	}))
}

func sendTelemetryWrapper() {
	defer func() {
		panichandler.PanicHandler("sendTelemetryWrapper", recover())
	}()
	ctx, cancelFn := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancelFn()
	beforeSendActivityUpdate(ctx)
	clientId := wstore.GetClientId()
	err := wcloud.SendAllTelemetry(clientId)
	if err != nil {
		log.Printf("[error] sending telemetry: %v\n", err)
	}
}

func updateTelemetryCounts(lastCounts telemetrydata.TEventProps) telemetrydata.TEventProps {
	ctx, cancelFn := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancelFn()
	var props telemetrydata.TEventProps
	props.CountBlocks, _ = wstore.DBGetCount[*waveobj.Block](ctx)
	props.CountTabs, _ = wstore.DBGetCount[*waveobj.Tab](ctx)
	props.CountWindows, _ = wstore.DBGetCount[*waveobj.Window](ctx)
	props.CountWorkspaces, _, _ = wstore.DBGetWSCounts(ctx)
	props.CountSSHConn = conncontroller.GetNumSSHHasConnected()
	props.CountWSLConn = wslconn.GetNumWSLHasConnected()
	props.CountJobs = jobcontroller.GetNumJobsRunning()
	props.CountJobsConnected = jobcontroller.GetNumJobsConnected()
	props.CountViews, _ = wstore.DBGetBlockViewCounts(ctx)

	fullConfig := wconfig.GetWatcher().GetFullConfig()
	customWidgets := fullConfig.CountCustomWidgets()
	customAIPresets := fullConfig.CountCustomAIPresets()
	customSettings := wconfig.CountCustomSettings()
	customAIModes := fullConfig.CountCustomAIModes()

	props.UserSet = &telemetrydata.TEventUserProps{
		SettingsCustomWidgets:   customWidgets,
		SettingsCustomAIPresets: customAIPresets,
		SettingsCustomSettings:  customSettings,
		SettingsCustomAIModes:   customAIModes,
	}

	secretsCount, err := secretstore.CountSecrets()
	if err == nil {
		props.UserSet.SettingsSecretsCount = secretsCount
	}

	if utilfn.CompareAsMarshaledJson(props, lastCounts) {
		return lastCounts
	}
	tevent := telemetrydata.MakeTEvent("app:counts", props)
	err = telemetry.RecordTEvent(ctx, tevent)
	if err != nil {
		log.Printf("error recording counts tevent: %v\n", err)
	}
	return props
}

func updateTelemetryCountsLoop() {
	defer func() {
		panichandler.PanicHandler("updateTelemetryCountsLoop", recover())
	}()
	var nextSend int64
	var lastCounts telemetrydata.TEventProps
	time.Sleep(TelemetryInitialCountsWait)
	for {
		if time.Now().Unix() > nextSend {
			nextSend = time.Now().Add(TelemetryCountsInterval).Unix()
			lastCounts = updateTelemetryCounts(lastCounts)
		}
		time.Sleep(TelemetryTick)
	}
}

func beforeSendActivityUpdate(ctx context.Context) {
	activity := wshrpc.ActivityUpdate{}
	activity.NumTabs, _ = wstore.DBGetCount[*waveobj.Tab](ctx)
	activity.NumBlocks, _ = wstore.DBGetCount[*waveobj.Block](ctx)
	activity.Blocks, _ = wstore.DBGetBlockViewCounts(ctx)
	activity.NumWindows, _ = wstore.DBGetCount[*waveobj.Window](ctx)
	activity.NumSSHConn = conncontroller.GetNumSSHHasConnected()
	activity.NumWSLConn = wslconn.GetNumWSLHasConnected()
	activity.NumWSNamed, activity.NumWS, _ = wstore.DBGetWSCounts(ctx)
	err := telemetry.UpdateActivity(ctx, activity)
	if err != nil {
		log.Printf("error updating before activity: %v\n", err)
	}
}

func startupActivityUpdate(firstLaunch bool) {
	defer func() {
		panichandler.PanicHandler("startupActivityUpdate", recover())
	}()
	initCtx, initCancel := context.WithTimeout(context.Background(), 5*time.Second)
	activity := wshrpc.ActivityUpdate{Startup: 1}
	err := telemetry.UpdateActivity(initCtx, activity) // set at least one record into activity (don't use go routine wrap here)
	initCancel()
	if err != nil {
		log.Printf("error updating startup activity: %v\n", err)
	}
	// Defer shell version subprocess probing so initial window & ConPTY restore have zero contention.
	time.Sleep(25 * time.Second)
	ctx, cancelFn := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancelFn()
	autoUpdateChannel := telemetry.AutoUpdateChannel()
	autoUpdateEnabled := telemetry.IsAutoUpdateEnabled()
	shellType, shellVersion, shellErr := shellutil.DetectShellTypeAndVersion()
	if shellErr != nil {
		shellType = "error"
		shellVersion = ""
	}
	userSetOnce := &telemetrydata.TEventUserProps{
		ClientInitialVersion: "v" + TermoveVersion,
	}
	tosTs := telemetry.GetTosAgreedTs()
	var cohortTime time.Time
	if tosTs > 0 {
		cohortTime = time.UnixMilli(tosTs)
	} else {
		cohortTime = time.Now()
	}
	cohortMonth := cohortTime.Format("2006-01")
	year, week := cohortTime.ISOWeek()
	cohortISOWeek := fmt.Sprintf("%04d-W%02d", year, week)
	userSetOnce.CohortMonth = cohortMonth
	userSetOnce.CohortISOWeek = cohortISOWeek
	fullConfig := wconfig.GetWatcher().GetFullConfig()
	props := telemetrydata.TEventProps{
		UserSet: &telemetrydata.TEventUserProps{
			ClientVersion:       "v" + wavebase.TermoveVersion,
			ClientBuildTime:     wavebase.BuildTime,
			ClientArch:          wavebase.ClientArch(),
			ClientOSRelease:     wavebase.UnameKernelRelease(),
			ClientIsDev:         wavebase.IsDevMode(),
			ClientPackageType:   wavebase.ClientPackageType(),
			ClientMacOSVersion:  wavebase.ClientMacOSVersion(),
			AutoUpdateChannel:   autoUpdateChannel,
			AutoUpdateEnabled:   autoUpdateEnabled,
			LocalShellType:      shellType,
			LocalShellVersion:   shellVersion,
			SettingsTransparent: fullConfig.Settings.WindowTransparent,
		},
		UserSetOnce: userSetOnce,
	}
	if firstLaunch {
		props.AppFirstLaunch = true
	}
	tevent := telemetrydata.MakeTEvent("app:startup", props)
	err = telemetry.RecordTEvent(ctx, tevent)
	if err != nil {
		log.Printf("error recording startup event: %v\n", err)
	}
}

func shutdownActivityUpdate() {
	ctx, cancelFn := context.WithTimeout(context.Background(), 1*time.Second)
	defer cancelFn()
	activity := wshrpc.ActivityUpdate{Shutdown: 1}
	err := telemetry.UpdateActivity(ctx, activity) // do NOT use the go routine wrap here (this needs to be synchronous)
	if err != nil {
		log.Printf("error updating shutdown activity: %v\n", err)
	}
	err = telemetry.TruncateActivityTEventForShutdown(ctx)
	if err != nil {
		log.Printf("error truncating activity t-event for shutdown: %v\n", err)
	}
	tevent := telemetrydata.MakeTEvent("app:shutdown", telemetrydata.TEventProps{})
	err = telemetry.RecordTEvent(ctx, tevent)
	if err != nil {
		log.Printf("error recording shutdown event: %v\n", err)
	}
}

func createMainWshClient() {
	rpc := wshserver.GetMainRpcClient()
	wshutil.DefaultRouter.RegisterTrustedLeaf(rpc, wshutil.DefaultRoute)
	wps.Broker.SetClient(wshutil.DefaultRouter)
	localInitialEnv := envutil.PruneInitialEnv(envutil.SliceToMap(os.Environ()))
	sockName := wavebase.GetDomainSocketName()
	remoteImpl := wshremote.MakeRemoteRpcServerImpl(nil, wshutil.DefaultRouter, wshclient.GetBareRpcClient(), true, localInitialEnv, sockName)
	localConnWsh := wshutil.MakeWshRpc(wshrpc.RpcContext{Conn: wshrpc.LocalConnName}, remoteImpl, "conn:local")
	go wshremote.RunSysInfoLoop(localConnWsh, wshrpc.LocalConnName)
	wshutil.DefaultRouter.RegisterTrustedLeaf(localConnWsh, wshutil.MakeConnectionRouteId(wshrpc.LocalConnName))
	wshfs.RpcClient = localConnWsh
	wshfs.RpcClientRouteId = wshutil.MakeConnectionRouteId(wshrpc.LocalConnName)
}

func grabAndRemoveEnvVars() error {
	err := authkey.SetAuthKeyFromEnv()
	if err != nil {
		return fmt.Errorf("setting auth key: %v", err)
	}
	err = wavebase.CacheAndRemoveEnvVars()
	if err != nil {
		return err
	}
	err = wcloud.CacheAndRemoveEnvVars()
	if err != nil {
		return err
	}

	// Remove TERMOVE env vars that leak from prod => dev
	os.Unsetenv("TERMOVE_CLIENTID")
	os.Unsetenv("TERMOVE_WORKSPACEID")
	os.Unsetenv("TERMOVE_TABID")
	os.Unsetenv("TERMOVE_BLOCKID")
	os.Unsetenv("TERMOVE_CONN")
	os.Unsetenv("TERMOVE_JWT")
	os.Unsetenv("TERMOVE_VERSION")

	return nil
}

func clearTempFiles() error {
	ctx, cancelFn := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelFn()
	client, err := wstore.DBGetSingleton[*waveobj.Client](ctx)
	if err != nil {
		return fmt.Errorf("error getting client: %v", err)
	}
	filestore.WFS.DeleteZone(ctx, client.TempOID)
	return nil
}

func maybeStartPprofServer() {
	settings := wconfig.GetWatcher().GetFullConfig().Settings
	if settings.DebugPprofMemProfileRate != nil {
		runtime.MemProfileRate = *settings.DebugPprofMemProfileRate
		log.Printf("set runtime.MemProfileRate to %d\n", runtime.MemProfileRate)
	}
	if settings.DebugPprofPort == nil {
		return
	}
	pprofPort := *settings.DebugPprofPort
	if pprofPort < 1 || pprofPort > 65535 {
		log.Printf("[error] debug:pprofport must be between 1 and 65535, got %d\n", pprofPort)
		return
	}
	go func() {
		addr := fmt.Sprintf("localhost:%d", pprofPort)
		log.Printf("starting pprof server on %s\n", addr)
		if err := http.ListenAndServe(addr, nil); err != nil {
			log.Printf("[error] pprof server failed: %v\n", err)
		}
	}()
}

func prewarmPrimaryActiveTabShells() {
	defer func() {
		panichandler.PanicHandler("prewarmPrimaryActiveTabShells", recover())
	}()
	if err := shellutil.InitCustomShellStartupFiles(); err != nil {
		log.Printf("error initializing shell startup files during prewarm: %v\n", err)
	}
	ctx, cancelFn := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelFn()
	clientData, err := wcore.GetClientData(ctx)
	if err != nil || clientData == nil || len(clientData.WindowIds) == 0 {
		return
	}
	winData, err := wstore.DBGet[*waveobj.Window](ctx, clientData.WindowIds[0])
	if err != nil || winData == nil || winData.WorkspaceId == "" {
		return
	}
	wsData, err := wstore.DBGet[*waveobj.Workspace](ctx, winData.WorkspaceId)
	if err != nil || wsData == nil || wsData.ActiveTabId == "" {
		return
	}
	tabData, err := wstore.DBGet[*waveobj.Tab](ctx, wsData.ActiveTabId)
	if err != nil || tabData == nil {
		return
	}
	for _, blockId := range tabData.BlockIds {
		if blockId == "" {
			continue
		}
		bdata, err := wstore.DBGet[*waveobj.Block](ctx, blockId)
		if err != nil || bdata == nil {
			continue
		}
		if bdata.Meta.GetString(waveobj.MetaKey_Controller, "") != blockcontroller.BlockController_Shell {
			continue
		}
		connName := bdata.Meta.GetString(waveobj.MetaKey_Connection, "")
		if connName != "" && connName != "local" {
			continue
		}
		if !bdata.Meta.GetBool(waveobj.MetaKey_CmdRunOnStart, true) || bdata.Meta.GetBool(waveobj.MetaKey_CmdClearOnStart, false) {
			continue
		}
		var prewarmOpts *waveobj.RuntimeOpts
		if bdata.RuntimeOpts != nil && bdata.RuntimeOpts.TermSize.Rows > 0 && bdata.RuntimeOpts.TermSize.Cols > 0 {
			prewarmOpts = bdata.RuntimeOpts
		} else {
			winW := winData.WinSize.Width
			if winW <= 0 {
				winW = 1440
			}
			winH := winData.WinSize.Height
			if winH <= 0 {
				winH = 900
			}
			estRows := max(24, (winH-110)/17)
			estCols := max(80, (winW-60)/8)
			prewarmOpts = &waveobj.RuntimeOpts{
				TermSize: waveobj.TermSize{Rows: estRows, Cols: estCols},
			}
		}
		if err := blockcontroller.ResyncController(ctx, tabData.OID, blockId, prewarmOpts, false); err != nil {
			log.Printf("error prewarming active tab shell %s: %v\n", blockId, err)
		}
	}
}

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--migrate-installation" {
		var request struct {
			Locations []migration.Location
			Host      bool
		}
		if err := json.NewDecoder(os.Stdin).Decode(&request); err != nil {
			log.Fatal(err)
		}
		if err := migration.Desktop(request.Locations, request.Host); err != nil {
			log.Fatal(err)
		}
		return
	}
	log.SetFlags(0) // disable timestamp since electron's winston logger already wraps with timestamp
	log.SetPrefix("[wavesrv] ")
	wavebase.TermoveVersion = TermoveVersion
	wavebase.BuildTime = BuildTime
	wshutil.DefaultRouter = wshutil.NewWshRouter()
	wshutil.DefaultRouter.SetAsRootRouter()

	err := grabAndRemoveEnvVars()
	if err != nil {
		log.Printf("[error] %v\n", err)
		return
	}
	err = service.ValidateServiceMap()
	if err != nil {
		log.Printf("error validating service map: %v\n", err)
		return
	}
	err = wavebase.EnsureTermoveDataDir()
	if err != nil {
		log.Printf("error ensuring Termove home dir: %v\n", err)
		return
	}
	err = wavebase.EnsureTermoveDBDir()
	if err != nil {
		log.Printf("error ensuring Termove db dir: %v\n", err)
		return
	}
	err = wavebase.EnsureTermoveConfigDir()
	if err != nil {
		log.Printf("error ensuring Termove config dir: %v\n", err)
		return
	}

	// TODO: rather than ensure this dir exists, we should let the editor recursively create parent dirs on save
	err = wavebase.EnsureTermovePresetsDir()
	if err != nil {
		log.Printf("error ensuring Termove presets dir: %v\n", err)
		return
	}
	err = wavebase.EnsureTermoveCachesDir()
	if err != nil {
		log.Printf("error ensuring Termove caches dir: %v\n", err)
		return
	}
	waveLock, err := wavebase.AcquireTermoveLock()
	if err != nil {
		log.Printf("error acquiring Termove lock (another instance of Termove is likely running): %v\n", err)
		return
	}
	defer func() {
		err = waveLock.Close()
		if err != nil {
			log.Printf("error releasing Termove lock: %v\n", err)
		}
	}()
	log.Printf("Termove version: %s (%s)\n", TermoveVersion, BuildTime)
	log.Printf("Termove data dir: %s\n", wavebase.GetTermoveDataDir())
	log.Printf("Termove config dir: %s\n", wavebase.GetTermoveConfigDir())
	err = filestore.InitFilestore()
	if err != nil {
		log.Printf("error initializing filestore: %v\n", err)
		return
	}
	err = wstore.InitWStore()
	if err != nil {
		log.Printf("error initializing wstore: %v\n", err)
		return
	}
	panichandler.PanicTelemetryHandler = panicTelemetryHandler
	go func() {
		defer func() {
			panichandler.PanicHandler("InitCustomShellStartupFiles", recover())
		}()
		err := shellutil.InitCustomShellStartupFiles()
		if err != nil {
			log.Printf("error initializing wsh and shell-integration files: %v\n", err)
		}
	}()
	firstLaunch, err := wcore.EnsureInitialData()
	if err != nil {
		log.Printf("error ensuring initial data: %v\n", err)
		return
	}
	if firstLaunch {
		log.Printf("first launch detected")
		if err := telemetry.InitNewProfile(wavebase.IsWindowsStore()); err != nil {
			log.Printf("initializing usage statistics: %v\n", err)
		}
	}
	err = clearTempFiles()
	if err != nil {
		log.Printf("error clearing temp files: %v\n", err)
		return
	}
	err = wcore.InitMainServer()
	if err != nil {
		log.Printf("error initializing mainserver: %v\n", err)
		return
	}

	err = shellutil.FixupTermoveZshHistory()
	if err != nil {
		log.Printf("error fixing up Termove zsh history: %v\n", err)
	}
	createMainWshClient()
	sigutil.InstallShutdownSignalHandlers(doShutdown)
	sigutil.InstallSIGUSR1Handler()
	wconfig.MigratePresetsBackgrounds()
	startConfigWatcher()
	aiusechat.InitAIModeConfigWatcher()
	maybeStartPprofServer()
	go stdinReadWatch()
	go telemetryLoop()
	setupTelemetryConfigHandler()
	go updateTelemetryCountsLoop()
	go backupCleanupLoop()
	go startupActivityUpdate(firstLaunch) // must be after startConfigWatcher()
	go telemetry.ReportFirstOpen()
	blocklogger.InitBlockLogger()
	jobcontroller.InitJobController()
	blockcontroller.InitBlockController()
	if !firstLaunch {
		go prewarmPrimaryActiveTabShells()
	}
	err = wcore.InitBadgeStore()
	if err != nil {
		log.Printf("error initializing badge store: %v\n", err)
		return
	}
	go func() {
		defer func() {
			panichandler.PanicHandler("GetSystemSummary", recover())
		}()
		time.Sleep(25 * time.Second)
		wavebase.GetSystemSummary()
	}()

	webListener, err := web.MakeTCPListener("web")
	if err != nil {
		log.Printf("error creating web listener: %v\n", err)
		return
	}
	wsListener, err := web.MakeTCPListener("websocket")
	if err != nil {
		log.Printf("error creating websocket listener: %v\n", err)
		return
	}
	go web.RunWebSocketServer(wsListener)
	unixListener, err := web.MakeUnixListener()
	if err != nil {
		log.Printf("error creating unix listener: %v\n", err)
		return
	}
	go func() {
		if BuildTime == "" {
			BuildTime = "0"
		}
		// use fmt instead of log here to make sure it goes directly to stderr
		fmt.Fprintf(os.Stderr, "WAVESRV-ESTART ws:%s web:%s version:%s buildtime:%s\n", wsListener.Addr(), webListener.Addr(), TermoveVersion, BuildTime)
	}()
	go wshutil.RunWshRpcOverListener(unixListener, nil)
	web.RunWebServer(webListener) // blocking
	runtime.KeepAlive(waveLock)
}
