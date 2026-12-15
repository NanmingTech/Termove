// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshfs

import (
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"log"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/connparse"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/relayconn"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc/wshclient"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshutil"
	"github.com/NanmingTech/Termove/protocols/sessionhost/filework"
	"github.com/google/uuid"
)

const (
	RemoteFileTransferSizeLimit = 32 * 1024 * 1024
	DefaultTimeout              = 30 * time.Second
	FileMode                    = os.FileMode(0644)
	DirMode                     = os.FileMode(0755) | os.ModeDir
	RecursiveRequiredError      = "recursive flag must be set for directory operations"
	MergeRequiredError          = "directory already exists at %q, set overwrite flag to delete the existing contents or set merge flag to merge the contents"
	OverwriteRequiredError      = "file already exists at %q, set overwrite flag to delete the existing file"
)

// This needs to be set by whoever initializes the client, either main-server or wshcmd-connserver
var RpcClient *wshutil.WshRpc
var RpcClientRouteId string

var (
	stagedUploadsMu    sync.Mutex
	activeStagedUris   = make(map[string]struct{})
	abortedStagedUris  = make(map[string]time.Time)
)

func isStagedUploadUri(uri string) bool {
	return strings.Contains(uri, filework.UploadPartPrefix) && strings.HasSuffix(uri, filework.UploadPartSuffix)
}

func trackStagedUploadUri(uri string) {
	if !isStagedUploadUri(uri) {
		return
	}
	stagedUploadsMu.Lock()
	activeStagedUris[uri] = struct{}{}
	delete(abortedStagedUris, uri)
	stagedUploadsMu.Unlock()
}

func untrackStagedUploadUri(uri string) {
	if !isStagedUploadUri(uri) {
		return
	}
	stagedUploadsMu.Lock()
	delete(activeStagedUris, uri)
	stagedUploadsMu.Unlock()
}

func isAbortedStagedUploadUri(uri string) bool {
	if !isStagedUploadUri(uri) {
		return false
	}
	stagedUploadsMu.Lock()
	defer stagedUploadsMu.Unlock()
	ts, ok := abortedStagedUris[uri]
	if !ok {
		return false
	}
	if time.Since(ts) > 60*time.Second {
		delete(abortedStagedUris, uri)
		return false
	}
	return true
}

func CleanupStagedUploads(ctx context.Context) int {
	now := time.Now()
	stagedUploadsMu.Lock()
	for k, ts := range abortedStagedUris {
		if now.Sub(ts) > 60*time.Second {
			delete(abortedStagedUris, k)
		}
	}
	uris := make([]string, 0, len(activeStagedUris))
	for uri := range activeStagedUris {
		uris = append(uris, uri)
		abortedStagedUris[uri] = now
		delete(activeStagedUris, uri)
	}
	stagedUploadsMu.Unlock()

	relayCleaned := cancelAllRelayActiveUploads(ctx)
	var wg sync.WaitGroup
	for _, uri := range uris {
		wg.Add(1)
		go func(target string) {
			defer wg.Done()
			cctx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
			defer cancel()
			_ = Delete(cctx, wshrpc.CommandDeleteFileData{Path: target, Recursive: false})
		}(uri)
	}
	wg.Wait()
	return len(uris) + relayCleaned
}

func parseConnection(ctx context.Context, path string) (*connparse.Connection, error) {
	conn, err := connparse.ParseURIAndReplaceCurrentHost(ctx, path)
	if err != nil {
		return nil, fmt.Errorf("error parsing connection %s: %w", path, err)
	}
	return conn, nil
}

func Read(ctx context.Context, data wshrpc.FileData) (*wshrpc.FileData, error) {
	if data.Info == nil {
		return nil, fmt.Errorf("file info is required")
	}
	log.Printf("Read: %v", data.Info.Path)
	conn, err := parseConnection(ctx, data.Info.Path)
	if err != nil {
		return nil, err
	}
	if _, isRelay := relayconn.IsRelayConn(conn.Host); isRelay {
		return relayReadData(ctx, conn.Host, conn.Path, data.At)
	}
	if sess, useSftp, sftpErr := getDirectSftpSession(ctx, conn.Host); useSftp {
		if sftpErr != nil {
			return nil, sftpErr
		}
		return sess.readData(conn.Path, data.At)
	}
	broker := RpcClient.StreamBroker
	if broker == nil {
		return nil, fmt.Errorf("stream broker not available")
	}
	if RpcClientRouteId == "" {
		return nil, fmt.Errorf("no route id available")
	}
	readerRouteId := RpcClientRouteId
	writerRouteId := wshutil.MakeConnectionRouteId(conn.Host)
	reader, streamMeta := broker.CreateStreamReader(readerRouteId, writerRouteId, 256*1024)
	defer reader.Close()
	stop := context.AfterFunc(ctx, func() { reader.Close() })
	defer stop()
	byteRange := ""
	if data.At != nil && data.At.Size > 0 {
		byteRange = fmt.Sprintf("%d-%d", data.At.Offset, data.At.Offset+int64(data.At.Size)-1)
	}
	remoteData := wshrpc.CommandRemoteFileStreamData{
		Path:       conn.Path,
		ByteRange:  byteRange,
		StreamMeta: *streamMeta,
	}
	fileInfo, err := wshclient.RemoteFileStreamCommand(RpcClient, remoteData, &wshrpc.RpcOpts{Route: writerRouteId})
	if err != nil {
		return nil, fmt.Errorf("starting remote file stream: %w", err)
	}
	var rawData []byte
	if fileInfo != nil && !fileInfo.IsDir {
		rawData, err = io.ReadAll(reader)
		if err != nil {
			return nil, fmt.Errorf("reading file stream: %w", err)
		}
	}
	rtnData := &wshrpc.FileData{Info: fileInfo}
	if len(rawData) > 0 {
		rtnData.Data64 = base64.StdEncoding.EncodeToString(rawData)
	}
	return rtnData, nil
}

func GetConnectionRouteId(ctx context.Context, path string) (string, error) {
	conn, err := parseConnection(ctx, path)
	if err != nil {
		return "", err
	}
	isSftp, isRelay := isDirectProviderConn(ctx, conn)
	if (isSftp || isRelay) && RpcClientRouteId != "" {
		return RpcClientRouteId, nil
	}
	return wshutil.MakeConnectionRouteId(conn.Host), nil
}

func FileStream(ctx context.Context, data wshrpc.CommandFileStreamData) (*wshrpc.FileInfo, error) {
	if data.Info == nil {
		return nil, fmt.Errorf("file info is required")
	}
	log.Printf("FileStream: %v", data.Info.Path)
	conn, err := parseConnection(ctx, data.Info.Path)
	if err != nil {
		return nil, err
	}
	if _, isRelay := relayconn.IsRelayConn(conn.Host); isRelay {
		return relayFileStream(ctx, conn.Host, conn.Path, data.ByteRange, data.StreamMeta)
	}
	if sess, useSftp, sftpErr := getDirectSftpSession(ctx, conn.Host); useSftp {
		if sftpErr != nil {
			return nil, sftpErr
		}
		return sess.fileStream(ctx, conn.Path, data.ByteRange, data.StreamMeta)
	}
	remoteData := wshrpc.CommandRemoteFileStreamData{
		Path:       conn.Path,
		ByteRange:  data.ByteRange,
		StreamMeta: data.StreamMeta,
	}
	return wshclient.RemoteFileStreamCommand(RpcClient, remoteData, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(conn.Host)})
}

func ListEntries(ctx context.Context, path string, opts *wshrpc.FileListOpts) ([]*wshrpc.FileInfo, error) {
	log.Printf("ListEntries: %v", path)
	conn, err := parseConnection(ctx, path)
	if err != nil {
		return nil, err
	}
	var entries []*wshrpc.FileInfo
	rtnCh := listEntriesStream(ctx, conn, opts)
	for respUnion := range rtnCh {
		if respUnion.Error != nil {
			return nil, respUnion.Error
		}
		resp := respUnion.Response
		entries = append(entries, resp.FileInfo...)
	}
	return entries, nil
}

func ListEntriesStream(ctx context.Context, path string, opts *wshrpc.FileListOpts) <-chan wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData] {
	log.Printf("ListEntriesStream: %v", path)
	conn, err := parseConnection(ctx, path)
	if err != nil {
		return wshutil.SendErrCh[wshrpc.CommandRemoteListEntriesRtnData](err)
	}
	return listEntriesStream(ctx, conn, opts)
}

func listEntriesStream(ctx context.Context, conn *connparse.Connection, opts *wshrpc.FileListOpts) <-chan wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData] {
	if _, isRelay := relayconn.IsRelayConn(conn.Host); isRelay {
		return relayListEntriesStream(ctx, conn.Host, conn.Path, opts)
	}
	if sess, useSftp, sftpErr := getDirectSftpSession(ctx, conn.Host); useSftp {
		if sftpErr != nil {
			return wshutil.SendErrCh[wshrpc.CommandRemoteListEntriesRtnData](sftpErr)
		}
		return sess.listEntriesStream(ctx, conn.Path, opts)
	}
	return wshclient.RemoteListEntriesCommand(RpcClient, wshrpc.CommandRemoteListEntriesData{Path: conn.Path, Opts: opts}, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(conn.Host)})
}

func Stat(ctx context.Context, path string) (*wshrpc.FileInfo, error) {
	log.Printf("Stat: %v", path)
	conn, err := parseConnection(ctx, path)
	if err != nil {
		return nil, err
	}
	return stat(ctx, conn)
}

func stat(ctx context.Context, conn *connparse.Connection) (*wshrpc.FileInfo, error) {
	if _, isRelay := relayconn.IsRelayConn(conn.Host); isRelay {
		return relayStat(ctx, conn.Host, conn.Path)
	}
	if sess, useSftp, sftpErr := getDirectSftpSession(ctx, conn.Host); useSftp {
		if sftpErr != nil {
			return nil, sftpErr
		}
		return sess.stat(conn.Path)
	}
	return wshclient.RemoteFileInfoCommand(RpcClient, conn.Path, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(conn.Host)})
}

func PutFile(ctx context.Context, data wshrpc.FileData) error {
	if data.Info == nil {
		return fmt.Errorf("file info is required")
	}
	log.Printf("PutFile: %v", data.Info.Path)
	conn, err := parseConnection(ctx, data.Info.Path)
	if err != nil {
		return err
	}
	fullUri := conn.GetFullURI()
	if isAbortedStagedUploadUri(fullUri) {
		return fmt.Errorf("transfer cancelled")
	}
	trackStagedUploadUri(fullUri)
	dataSize := base64.StdEncoding.DecodedLen(len(data.Data64))
	if dataSize > RemoteFileTransferSizeLimit {
		untrackStagedUploadUri(fullUri)
		return fmt.Errorf("file data size %d exceeds transfer limit of %d bytes", dataSize, RemoteFileTransferSizeLimit)
	}
	info := data.Info
	if info == nil {
		info = &wshrpc.FileInfo{Opts: &wshrpc.FileOpts{}}
	} else if info.Opts == nil {
		info = &wshrpc.FileInfo{}
		*info = *data.Info
		info.Opts = &wshrpc.FileOpts{}
	}
	info.Path = conn.Path
	info.Opts.Truncate = true
	data.Info = info
	var writeErr error
	if _, isRelay := relayconn.IsRelayConn(conn.Host); isRelay {
		writeErr = relayWriteFile(ctx, conn.Host, data)
	} else if sess, useSftp, sftpErr := getDirectSftpSession(ctx, conn.Host); useSftp {
		if sftpErr != nil {
			writeErr = sftpErr
		} else {
			writeErr = sess.writeFile(data)
		}
	} else {
		writeErr = wshclient.RemoteWriteFileCommand(RpcClient, data, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(conn.Host)})
	}
	if writeErr != nil {
		untrackStagedUploadUri(fullUri)
	}
	return writeErr
}

func Append(ctx context.Context, data wshrpc.FileData) error {
	if data.Info == nil {
		return fmt.Errorf("file info is required")
	}
	log.Printf("Append: %v", data.Info.Path)
	conn, err := parseConnection(ctx, data.Info.Path)
	if err != nil {
		return err
	}
	fullUri := conn.GetFullURI()
	if isAbortedStagedUploadUri(fullUri) {
		return fmt.Errorf("transfer cancelled")
	}
	dataSize := base64.StdEncoding.DecodedLen(len(data.Data64))
	if dataSize > RemoteFileTransferSizeLimit {
		return fmt.Errorf("file data size %d exceeds transfer limit of %d bytes", dataSize, RemoteFileTransferSizeLimit)
	}
	info := data.Info
	if info == nil {
		info = &wshrpc.FileInfo{Path: conn.Path, Opts: &wshrpc.FileOpts{}}
	} else if info.Opts == nil {
		info.Opts = &wshrpc.FileOpts{}
	}
	info.Path = conn.Path
	info.Opts.Append = true
	data.Info = info
	if _, isRelay := relayconn.IsRelayConn(conn.Host); isRelay {
		return relayWriteFile(ctx, conn.Host, data)
	}
	if sess, useSftp, sftpErr := getDirectSftpSession(ctx, conn.Host); useSftp {
		if sftpErr != nil {
			return sftpErr
		}
		return sess.writeFile(data)
	}
	return wshclient.RemoteWriteFileCommand(RpcClient, data, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(conn.Host)})
}

func Mkdir(ctx context.Context, path string) error {
	log.Printf("Mkdir: %v", path)
	conn, err := parseConnection(ctx, path)
	if err != nil {
		return err
	}
	if _, isRelay := relayconn.IsRelayConn(conn.Host); isRelay {
		return relayMkdir(ctx, conn.Host, conn.Path)
	}
	if sess, useSftp, sftpErr := getDirectSftpSession(ctx, conn.Host); useSftp {
		if sftpErr != nil {
			return sftpErr
		}
		return sess.mkdir(conn.Path)
	}
	return wshclient.RemoteMkdirCommand(RpcClient, conn.Path, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(conn.Host)})
}

func Move(ctx context.Context, data wshrpc.CommandFileCopyData) error {
	opts := data.Opts
	if opts == nil {
		opts = &wshrpc.FileCopyOpts{}
	}
	log.Printf("Move: srcuri: %v, desturi: %v, opts: %v", data.SrcUri, data.DestUri, opts)
	srcConn, err := parseConnection(ctx, data.SrcUri)
	if err != nil {
		return fmt.Errorf("error parsing source connection: %w", err)
	}
	destConn, err := parseConnection(ctx, data.DestUri)
	if err != nil {
		return fmt.Errorf("error parsing destination connection: %w", err)
	}
	srcFullUri := srcConn.GetFullURI()
	if isAbortedStagedUploadUri(srcFullUri) {
		return fmt.Errorf("transfer cancelled")
	}
	destHasSlash := strings.HasSuffix(data.DestUri, "/")
	if srcConn.Host != destConn.Host {
		isDir, err := copyInternal(ctx, srcConn, destConn, destHasSlash, opts)
		if err != nil {
			return fmt.Errorf("cannot copy %q to %q: %w", data.SrcUri, data.DestUri, err)
		}
		err = delete_(ctx, srcConn, opts.Recursive && isDir)
		if err == nil {
			untrackStagedUploadUri(srcFullUri)
		}
		return err
	}
	err = moveInternal(ctx, srcConn, destConn, destHasSlash, opts)
	if err == nil {
		untrackStagedUploadUri(srcFullUri)
	}
	return err
}

func Copy(ctx context.Context, data wshrpc.CommandFileCopyData) error {
	opts := data.Opts
	if opts == nil {
		opts = &wshrpc.FileCopyOpts{}
	}
	log.Printf("Copy: srcuri: %v, desturi: %v, opts: %v", data.SrcUri, data.DestUri, opts)
	srcConn, err := parseConnection(ctx, data.SrcUri)
	if err != nil {
		return fmt.Errorf("error parsing source connection: %w", err)
	}
	destConn, err := parseConnection(ctx, data.DestUri)
	if err != nil {
		return fmt.Errorf("error parsing destination connection: %w", err)
	}
	_, err = copyInternal(ctx, srcConn, destConn, strings.HasSuffix(data.DestUri, "/"), opts)
	return err
}

func Delete(ctx context.Context, data wshrpc.CommandDeleteFileData) error {
	log.Printf("Delete: %v", data)
	conn, err := parseConnection(ctx, data.Path)
	if err != nil {
		return err
	}
	untrackStagedUploadUri(conn.GetFullURI())
	return delete_(ctx, conn, data.Recursive)
}

func delete_(ctx context.Context, conn *connparse.Connection, recursive bool) error {
	if _, isRelay := relayconn.IsRelayConn(conn.Host); isRelay {
		return relayDelete(ctx, conn.Host, conn.Path, recursive)
	}
	if sess, useSftp, sftpErr := getDirectSftpSession(ctx, conn.Host); useSftp {
		if sftpErr != nil {
			return sftpErr
		}
		return sess.deletePath(conn.Path, recursive)
	}
	return wshclient.RemoteFileDeleteCommand(RpcClient, wshrpc.CommandDeleteFileData{Path: conn.Path, Recursive: recursive}, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(conn.Host)})
}

func Join(ctx context.Context, path string, parts ...string) (*wshrpc.FileInfo, error) {
	log.Printf("Join: %v", path)
	conn, err := parseConnection(ctx, path)
	if err != nil {
		return nil, err
	}
	if _, isRelay := relayconn.IsRelayConn(conn.Host); isRelay {
		return relayJoin(ctx, conn.Host, conn.Path, parts...)
	}
	if sess, useSftp, sftpErr := getDirectSftpSession(ctx, conn.Host); useSftp {
		if sftpErr != nil {
			return nil, sftpErr
		}
		return sess.joinPaths(conn.Path, parts...)
	}
	return wshclient.RemoteFileJoinCommand(RpcClient, append([]string{conn.Path}, parts...), &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(conn.Host)})
}

func moveInternal(ctx context.Context, srcConn, destConn *connparse.Connection, destHasSlash bool, opts *wshrpc.FileCopyOpts) error {
	if srcConn.Host != destConn.Host {
		return fmt.Errorf("move internal, src and dest hosts do not match")
	}
	if opts == nil {
		opts = &wshrpc.FileCopyOpts{}
	}
	if _, isRelay := relayconn.IsRelayConn(destConn.Host); isRelay {
		return relayMoveSameHost(ctx, destConn.Host, srcConn.Path, destConn.Path, destHasSlash, opts)
	}
	if sess, useSftp, sftpErr := getDirectSftpSession(ctx, destConn.Host); useSftp {
		if sftpErr != nil {
			return sftpErr
		}
		return sess.moveSameHost(srcConn.Path, destConn.Path, destHasSlash, opts)
	}
	timeout := opts.Timeout
	if timeout == 0 {
		timeout = DefaultTimeout.Milliseconds()
	}
	return wshclient.RemoteFileMoveCommand(RpcClient, wshrpc.CommandFileCopyData{SrcUri: srcConn.GetFullURI(), DestUri: destConn.GetFullURI(), Opts: opts}, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(destConn.Host), Timeout: timeout})
}

func joinUriPath(dirPath, name string) string {
	cleanedDir := strings.TrimSuffix(strings.ReplaceAll(dirPath, `\`, "/"), "/")
	if cleanedDir == "" || cleanedDir == "/" {
		return "/" + name
	}
	return cleanedDir + "/" + name
}

func copyViaDirectProviders(ctx context.Context, srcConn, destConn *connparse.Connection, destHasSlash bool, opts *wshrpc.FileCopyOpts) (bool, error) {
	if opts != nil && opts.Overwrite && opts.Merge {
		return false, fmt.Errorf("cannot specify both overwrite and merge")
	}
	if opts != nil && opts.Recursive {
		return false, fmt.Errorf("directory copying is not supported")
	}
	srcInfo, err := stat(ctx, srcConn)
	if err != nil {
		return false, err
	}
	if srcInfo == nil || srcInfo.NotFound {
		return false, fmt.Errorf("source file %q does not exist", srcConn.GetFullURI())
	}
	if srcInfo.IsDir {
		return false, fmt.Errorf("copying directories is not supported")
	}
	if srcInfo.Size > RemoteFileTransferSizeLimit {
		return false, fmt.Errorf("file %q size %d exceeds transfer limit of %d bytes", srcConn.GetFullURI(), srcInfo.Size, RemoteFileTransferSizeLimit)
	}

	destInfo, err := stat(ctx, destConn)
	if err != nil {
		return false, err
	}
	finalDestPath := destConn.Path
	destDir := destInfo.Dir
	if (!destInfo.NotFound && destInfo.IsDir) || destHasSlash {
		baseDir := destInfo.Path
		if baseDir == "" {
			baseDir = destConn.Path
		}
		finalDestPath = joinUriPath(baseDir, srcInfo.Name)
		destDir = baseDir
	}

	finalDestConn := &connparse.Connection{
		Scheme: destConn.Scheme,
		Host:   destConn.Host,
		Path:   finalDestPath,
	}
	finalInfo, err := stat(ctx, finalDestConn)
	if err != nil {
		return false, err
	}
	if !finalInfo.NotFound {
		if finalInfo.IsDir {
			return false, fmt.Errorf("destination is a directory")
		}
		if opts == nil || !opts.Overwrite {
			return false, fmt.Errorf(OverwriteRequiredError, finalInfo.Path)
		}
	}
	if destDir == "" {
		destDir = finalInfo.Dir
	}

	stagingName := filework.UploadPartPrefix + strings.ToLower(uuid.NewString()) + filework.UploadPartSuffix
	stagingConn := &connparse.Connection{
		Scheme: destConn.Scheme,
		Host:   destConn.Host,
		Path:   joinUriPath(destDir, stagingName),
	}
	stagingUri := stagingConn.GetFullURI()
	srcUri := srcConn.GetFullURI()
	cleanupStaging := func() {
		_ = Delete(context.Background(), wshrpc.CommandDeleteFileData{Path: stagingUri, Recursive: false})
	}

	if srcInfo.Size == 0 {
		if err := PutFile(ctx, wshrpc.FileData{Info: &wshrpc.FileInfo{Path: stagingUri}, Data64: ""}); err != nil {
			cleanupStaging()
			return false, err
		}
	} else {
		const copyChunkSize = 1024 * 1024
		for offset := int64(0); offset < srcInfo.Size; offset += copyChunkSize {
			ask := int(min(int64(copyChunkSize), srcInfo.Size-offset))
			chunkData, readErr := Read(ctx, wshrpc.FileData{
				Info: &wshrpc.FileInfo{Path: srcUri},
				At:   &wshrpc.FileDataAt{Offset: offset, Size: ask},
			})
			if readErr != nil {
				cleanupStaging()
				return false, readErr
			}
			var writeErr error
			if offset == 0 {
				writeErr = PutFile(ctx, wshrpc.FileData{
					Info:   &wshrpc.FileInfo{Path: stagingUri},
					Data64: chunkData.Data64,
				})
			} else {
				writeErr = Append(ctx, wshrpc.FileData{
					Info:   &wshrpc.FileInfo{Path: stagingUri},
					Data64: chunkData.Data64,
				})
			}
			if writeErr != nil {
				cleanupStaging()
				return false, writeErr
			}
		}
	}

	if err := moveInternal(ctx, stagingConn, finalDestConn, false, &wshrpc.FileCopyOpts{
		Overwrite: opts != nil && opts.Overwrite,
		Timeout:   opts.Timeout,
	}); err != nil {
		cleanupStaging()
		return false, err
	}
	return false, nil
}

func copyInternal(ctx context.Context, srcConn, destConn *connparse.Connection, destHasSlash bool, opts *wshrpc.FileCopyOpts) (bool, error) {
	if opts == nil {
		opts = &wshrpc.FileCopyOpts{}
	}
	srcSftp, srcRelay := isDirectProviderConn(ctx, srcConn)
	destSftp, destRelay := isDirectProviderConn(ctx, destConn)
	if srcSftp || srcRelay || destSftp || destRelay {
		return copyViaDirectProviders(ctx, srcConn, destConn, destHasSlash, opts)
	}
	timeout := opts.Timeout
	if timeout == 0 {
		timeout = DefaultTimeout.Milliseconds()
	}
	return wshclient.RemoteFileCopyCommand(RpcClient, wshrpc.CommandFileCopyData{SrcUri: srcConn.GetFullURI(), DestUri: destConn.GetFullURI(), Opts: opts}, &wshrpc.RpcOpts{Route: wshutil.MakeConnectionRouteId(destConn.Host), Timeout: timeout})
}
