// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package wshfs

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/panichandler"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/relayconn"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/util/fileutil"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshutil"
	"github.com/NanmingTech/Termove/protocols/sessionhost/filework"
)

type relayStagedUpload struct {
	dir      string
	uploadID string
	written  int64
}

var relayUploadsMu sync.Mutex
var relayActiveUploads = make(map[string]*relayStagedUpload)

func relayUploadKey(connName, cleanDisp string) string {
	return connName + "\x00" + cleanDisp
}

func cancelAllRelayActiveUploads(ctx context.Context) int {
	type pendingCancel struct {
		connName string
		dir      string
		uploadID string
	}
	relayUploadsMu.Lock()
	items := make([]pendingCancel, 0, len(relayActiveUploads))
	for key, active := range relayActiveUploads {
		delete(relayActiveUploads, key)
		if active == nil || active.uploadID == "" {
			continue
		}
		sep := strings.IndexByte(key, 0)
		if sep <= 0 {
			continue
		}
		items = append(items, pendingCancel{
			connName: key[:sep],
			dir:      active.dir,
			uploadID: active.uploadID,
		})
	}
	relayUploadsMu.Unlock()

	var wg sync.WaitGroup
	for _, item := range items {
		wg.Add(1)
		go func(p pendingCancel) {
			defer wg.Done()
			cctx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
			defer cancel()
			_, _ = relayconn.RequestFiles(cctx, p.connName, "", filework.Request{
				Op:        "upload_cancel",
				Dir:       p.dir,
				UploadID:  p.uploadID,
				Confirmed: true,
			})
		}(item)
	}
	wg.Wait()
	return len(items)
}

func normalizeRelayDisplayPath(p string, isWindows bool) string {
	if isWindows || isWindowsSftpPath(p) {
		if strings.TrimSpace(p) == "/" {
			return "/"
		}
		return normalizeWindowsDisplayPath(p)
	}
	s := strings.ReplaceAll(strings.TrimSpace(p), `\`, "/")
	if s == "" || s == "~" {
		return "~"
	}
	if strings.HasPrefix(s, "~/") {
		return s
	}
	return path.Clean(s)
}

func relayParentDisplayPath(entryPath, entryParent string, isWindows bool) string {
	disp := normalizeRelayDisplayPath(entryPath, isWindows)
	if disp == "/" {
		return "/"
	}
	if isWindows || isWindowsSftpPath(disp) {
		if len(disp) == 3 && filework.IsWindowsDriveLetter(disp[0]) && disp[1] == ':' && disp[2] == '/' {
			return "/"
		}
		if entryParent != "" {
			return normalizeWindowsDisplayPath(entryParent)
		}
		idx := strings.LastIndex(strings.TrimSuffix(disp, "/"), "/")
		if idx <= 2 {
			return disp[:3]
		}
		return disp[:idx]
	}
	if entryParent != "" {
		return path.Clean(strings.ReplaceAll(entryParent, `\`, "/"))
	}
	return path.Dir(disp)
}

func splitRelayDirAndBase(rawPath string, isWindows bool) (dir string, base string, err error) {
	norm := normalizeRelayDisplayPath(rawPath, isWindows)
	if norm == "" || norm == "/" || norm == "~" {
		return "", "", fmt.Errorf("invalid target file path %q", rawPath)
	}
	if (isWindows || isWindowsSftpPath(norm)) && len(norm) == 3 && norm[1] == ':' && norm[2] == '/' {
		return "", "", fmt.Errorf("cannot write to drive root %q", rawPath)
	}
	trimmed := strings.TrimSuffix(norm, "/")
	idx := strings.LastIndex(trimmed, "/")
	if idx < 0 {
		return "~", trimmed, nil
	}
	if idx == 0 {
		return "/", trimmed[1:], nil
	}
	if (isWindows || isWindowsSftpPath(trimmed)) && idx == 2 && trimmed[1] == ':' {
		return trimmed[:3], trimmed[3:], nil
	}
	return trimmed[:idx], trimmed[idx+1:], nil
}

func decodeRelayData[T any](resp *filework.Response) (*T, error) {
	if resp == nil {
		return nil, fmt.Errorf("empty relay response")
	}
	if resp.Error != "" {
		return nil, errors.New(resp.Error)
	}
	raw, err := json.Marshal(resp.Data)
	if err != nil {
		return nil, err
	}
	var out T
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func relayEntryToFileInfo(e filework.Entry, platform, home string, drives []string, extended bool) *wshrpc.FileInfo {
	isWin := platform == "windows" || isWindowsSftpPath(e.Path) || isWindowsSftpPath(home)
	plat := "posix"
	if isWin {
		plat = "windows"
	}
	dispPath := normalizeRelayDisplayPath(e.Path, isWin)
	dispHome := home
	if dispHome != "" {
		dispHome = normalizeRelayDisplayPath(dispHome, isWin)
	}
	parentDisp := relayParentDisplayPath(e.Path, e.Dir, isWin)
	mimeType := e.MimeType
	if e.IsDir {
		mimeType = "directory"
	} else if mimeType == "" {
		mimeType = fileutil.DetectMimeType(dispPath, nil, false)
	}
	size := e.Size
	if e.IsDir {
		size = -1
	}
	mode := FileMode
	if e.IsDir {
		mode = DirMode
	}
	modeStr := e.Mode
	if modeStr == "" {
		modeStr = mode.String()
	}
	rtn := &wshrpc.FileInfo{
		Path:           dispPath,
		Dir:            parentDisp,
		Name:           e.Name,
		NotFound:       e.NotFound,
		Size:           size,
		Mode:           mode,
		ModeStr:        modeStr,
		ModTime:        e.ModTime,
		IsDir:          e.IsDir,
		Symlink:        e.Symlink,
		SupportsMkdir:  true,
		MimeType:       mimeType,
		ReadOnly:       e.ReadOnly,
		RemotePlatform: plat,
		HomeDir:        dispHome,
	}
	if extended && e.IsDir && len(drives) > 0 {
		rtn.Drives = append([]string(nil), drives...)
	}
	return rtn
}

func relayHostIsWindows(ctx context.Context, connName string) (bool, string, []string, error) {
	if err := relayconn.EnsureConnection(ctx, connName); err != nil {
		return false, "", nil, err
	}
	plat, home, drives := relayconn.GetHostMetadata(connName)
	isWin := plat == "windows" || isWindowsSftpPath(home)
	return isWin, home, drives, nil
}

func relayRequestPath(rawPath string) string {
	trimmed := strings.TrimSpace(rawPath)
	if trimmed == "" {
		return "~"
	}
	return trimmed
}

func relayStat(ctx context.Context, connName string, rawPath string) (*wshrpc.FileInfo, error) {
	isWin, home, drives, err := relayHostIsWindows(ctx, connName)
	if err != nil {
		return nil, err
	}
	if isWin && strings.TrimSpace(rawPath) == "/" {
		dispHome := ""
		if home != "" {
			dispHome = normalizeWindowsDisplayPath(home)
		}
		return &wshrpc.FileInfo{
			Path:           "/",
			Dir:            "/",
			Name:           "/",
			Size:           -1,
			Mode:           DirMode,
			ModeStr:        DirMode.String(),
			ModTime:        time.Now().UnixMilli(),
			IsDir:          true,
			MimeType:       "directory",
			SupportsMkdir:  false,
			Drives:         drives,
			RemotePlatform: "windows",
			HomeDir:        dispHome,
		}, nil
	}
	resp, err := relayconn.RequestFiles(ctx, connName, "", filework.Request{
		Op:   "info",
		Path: relayRequestPath(rawPath),
	})
	if err != nil {
		return nil, err
	}
	infoRes, err := decodeRelayData[filework.InfoResult](resp)
	if err != nil {
		return nil, err
	}
	return relayEntryToFileInfo(infoRes.Entry, infoRes.Platform, infoRes.Home, infoRes.Drives, true), nil
}

func relayListEntriesStream(ctx context.Context, connName string, rawPath string, opts *wshrpc.FileListOpts) <-chan wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData] {
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData], 16)
	go func() {
		defer func() {
			panichandler.PanicHandler("relayfs:relayListEntriesStream", recover())
		}()
		defer close(ch)

		isWin, home, drives, err := relayHostIsWindows(ctx, connName)
		if err != nil {
			ch <- wshutil.RespErr[wshrpc.CommandRemoteListEntriesRtnData](err)
			return
		}
		if isWin && strings.TrimSpace(rawPath) == "/" {
			dispHome := ""
			if home != "" {
				dispHome = normalizeWindowsDisplayPath(home)
			}
			nowMs := time.Now().UnixMilli()
			entries := make([]*wshrpc.FileInfo, 0, len(drives))
			for _, drv := range drives {
				entries = append(entries, &wshrpc.FileInfo{
					Path:           drv + "/",
					Dir:            "/",
					Name:           drv,
					Size:           -1,
					Mode:           DirMode,
					ModeStr:        DirMode.String(),
					ModTime:        nowMs,
					IsDir:          true,
					MimeType:       "directory",
					SupportsMkdir:  true,
					RemotePlatform: "windows",
					HomeDir:        dispHome,
				})
			}
			ch <- wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData]{
				Response: wshrpc.CommandRemoteListEntriesRtnData{FileInfo: entries},
			}
			return
		}

		resp, err := relayconn.RequestFiles(ctx, connName, "", filework.Request{
			Op:         "list",
			Path:       relayRequestPath(rawPath),
			ShowHidden: true,
		})
		if err != nil {
			ch <- wshutil.RespErr[wshrpc.CommandRemoteListEntriesRtnData](err)
			return
		}
		listRes, err := decodeRelayData[filework.ListResult](resp)
		if err != nil {
			ch <- wshutil.RespErr[wshrpc.CommandRemoteListEntriesRtnData](err)
			return
		}

		limit := wshrpc.MaxDirSize
		offset := 0
		if opts != nil {
			if opts.Limit > 0 {
				limit = opts.Limit
			}
			if opts.Offset > 0 {
				offset = opts.Offset
			}
		}

		var batch []*wshrpc.FileInfo
		for idx, entry := range listRes.Entries {
			if ctx.Err() != nil {
				ch <- wshutil.RespErr[wshrpc.CommandRemoteListEntriesRtnData](ctx.Err())
				return
			}
			if idx < offset {
				continue
			}
			if idx >= offset+limit {
				break
			}
			batch = append(batch, relayEntryToFileInfo(entry, listRes.Platform, listRes.Home, listRes.Drives, false))
			if len(batch) >= wshrpc.DirChunkSize {
				ch <- wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData]{
					Response: wshrpc.CommandRemoteListEntriesRtnData{FileInfo: batch},
				}
				batch = nil
			}
		}
		if len(batch) > 0 {
			ch <- wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData]{
				Response: wshrpc.CommandRemoteListEntriesRtnData{FileInfo: batch},
			}
		}
	}()
	return ch
}

func relayReadRangeBytes(ctx context.Context, connName string, reqPath string, startOffset int64, totalLen int64) ([]byte, error) {
	if totalLen <= 0 {
		return nil, nil
	}
	out := make([]byte, 0, totalLen)
	cur := startOffset
	remaining := totalLen
	for remaining > 0 {
		ask := int(min(remaining, int64(filework.DefaultChunkBytes)))
		resp, err := relayconn.RequestFiles(ctx, connName, "", filework.Request{
			Op:     "read",
			Path:   reqPath,
			Offset: cur,
			Length: ask,
		})
		if err != nil {
			return nil, err
		}
		readRes, err := decodeRelayData[filework.ReadResult](resp)
		if err != nil {
			return nil, err
		}
		chunk, err := base64.StdEncoding.DecodeString(readRes.Data64)
		if err != nil {
			return nil, err
		}
		out = append(out, chunk...)
		cur += int64(len(chunk))
		remaining -= int64(len(chunk))
		if readRes.EOF || len(chunk) == 0 {
			break
		}
	}
	return out, nil
}

func relayReadData(ctx context.Context, connName string, rawPath string, at *wshrpc.FileDataAt) (*wshrpc.FileData, error) {
	info, err := relayStat(ctx, connName, rawPath)
	if err != nil {
		return nil, err
	}
	if info.NotFound || info.IsDir {
		return &wshrpc.FileData{Info: info}, nil
	}
	var rawBytes []byte
	reqPath := relayRequestPath(rawPath)
	if at != nil && at.Size > 0 {
		if at.Offset < 0 {
			return nil, fmt.Errorf("invalid read offset")
		}
		rawBytes, err = relayReadRangeBytes(ctx, connName, reqPath, at.Offset, int64(min(at.Size, int(RemoteFileTransferSizeLimit))))
		if err != nil {
			return nil, err
		}
	} else {
		if info.Size > RemoteFileTransferSizeLimit {
			return nil, fmt.Errorf("file size %d exceeds read limit %d", info.Size, RemoteFileTransferSizeLimit)
		}
		if info.Size > 0 {
			rawBytes, err = relayReadRangeBytes(ctx, connName, reqPath, 0, info.Size)
			if err != nil {
				return nil, err
			}
		}
	}
	rtn := &wshrpc.FileData{Info: info}
	if len(rawBytes) > 0 {
		rtn.Data64 = base64.StdEncoding.EncodeToString(rawBytes)
	}
	return rtn, nil
}

func relayFileStream(ctx context.Context, connName string, rawPath string, byteRange string, streamMeta wshrpc.StreamMeta) (*wshrpc.FileInfo, error) {
	if RpcClient == nil || RpcClient.StreamBroker == nil {
		return nil, fmt.Errorf("stream broker not available")
	}
	if RpcClientRouteId != "" {
		streamMeta.WriterRouteId = RpcClientRouteId
	}
	info, err := relayStat(ctx, connName, rawPath)
	if err != nil {
		return nil, err
	}
	if info.NotFound || info.IsDir {
		writer, wErr := RpcClient.StreamBroker.CreateStreamWriter(&streamMeta)
		if wErr == nil {
			_ = writer.Close()
		}
		return info, nil
	}
	br, err := fileutil.ParseByteRange(byteRange)
	if err != nil {
		return nil, err
	}
	start := int64(0)
	end := info.Size - 1
	if !br.All {
		start = br.Start
		if !br.OpenEnd && br.End < end {
			end = br.End
		}
	}
	writer, err := RpcClient.StreamBroker.CreateStreamWriter(&streamMeta)
	if err != nil {
		return nil, err
	}
	reqPath := relayRequestPath(rawPath)
	go func() {
		defer func() {
			panichandler.PanicHandler("relayfs:relayFileStream", recover())
		}()
		defer writer.Close()

		cur := start
		for cur <= end {
			if ctx.Err() != nil {
				return
			}
			ask := int(min(end-cur+1, int64(filework.DefaultChunkBytes)))
			resp, reqErr := relayconn.RequestFiles(ctx, connName, "", filework.Request{
				Op:     "read",
				Path:   reqPath,
				Offset: cur,
				Length: ask,
			})
			if reqErr != nil {
				_ = writer.CloseWithError(reqErr)
				return
			}
			readRes, decErr := decodeRelayData[filework.ReadResult](resp)
			if decErr != nil {
				_ = writer.CloseWithError(decErr)
				return
			}
			chunk, decErr := base64.StdEncoding.DecodeString(readRes.Data64)
			if decErr != nil {
				_ = writer.CloseWithError(decErr)
				return
			}
			if len(chunk) > 0 {
				if _, wErr := writer.Write(chunk); wErr != nil {
					return
				}
				cur += int64(len(chunk))
			}
			if readRes.EOF || len(chunk) == 0 {
				return
			}
		}
	}()
	return info, nil
}

func relayUploadCompleteBuffer(ctx context.Context, connName, dir, baseName string, rawBytes []byte, overwrite bool) error {
	policy := ""
	if overwrite {
		policy = "overwrite"
	}
	firstLen := min(len(rawBytes), filework.DefaultChunkBytes)
	first64 := ""
	if firstLen > 0 {
		first64 = base64.StdEncoding.EncodeToString(rawBytes[:firstLen])
	}
	beginResp, err := relayconn.RequestFiles(ctx, connName, "", filework.Request{
		Op:             "upload_begin",
		Dir:            dir,
		Name:           baseName,
		Size:           int64(len(rawBytes)),
		Data64:         first64,
		ConflictPolicy: policy,
		Confirmed:      true,
	})
	if err != nil {
		return err
	}
	beginRes, err := decodeRelayData[filework.UploadResult](beginResp)
	if err != nil {
		return err
	}
	if beginRes.Exists {
		return fmt.Errorf(OverwriteRequiredError, path.Join(dir, baseName))
	}
	uploadID := beginRes.UploadID
	cancelOnFail := func() {
		_, _ = relayconn.RequestFiles(context.Background(), connName, "", filework.Request{
			Op:        "upload_cancel",
			Dir:       dir,
			UploadID:  uploadID,
			Confirmed: true,
		})
	}
	offset := firstLen
	for offset < len(rawBytes) {
		end := min(offset+filework.DefaultChunkBytes, len(rawBytes))
		chunkResp, cErr := relayconn.RequestFiles(ctx, connName, "", filework.Request{
			Op:        "upload_chunk",
			Dir:       dir,
			UploadID:  uploadID,
			Offset:    int64(offset),
			Data64:    base64.StdEncoding.EncodeToString(rawBytes[offset:end]),
			Confirmed: true,
		})
		if cErr != nil {
			cancelOnFail()
			return cErr
		}
		if _, decErr := decodeRelayData[filework.UploadResult](chunkResp); decErr != nil {
			cancelOnFail()
			return decErr
		}
		offset = end
	}
	commitResp, err := relayconn.RequestFiles(ctx, connName, "", filework.Request{
		Op:             "upload_commit",
		Dir:            dir,
		UploadID:       uploadID,
		Name:           baseName,
		Size:           int64(len(rawBytes)),
		ConflictPolicy: policy,
		Confirmed:      true,
	})
	if err != nil {
		cancelOnFail()
		return err
	}
	commitRes, err := decodeRelayData[filework.UploadResult](commitResp)
	if err != nil {
		cancelOnFail()
		return err
	}
	if commitRes.Exists {
		cancelOnFail()
		return fmt.Errorf(OverwriteRequiredError, path.Join(dir, baseName))
	}
	return nil
}

func isStagingPartName(base string) bool {
	return strings.HasPrefix(base, filework.UploadPartPrefix) && strings.HasSuffix(base, filework.UploadPartSuffix)
}

func relayWriteFile(ctx context.Context, connName string, data wshrpc.FileData) error {
	if data.Info == nil {
		return fmt.Errorf("file info is required")
	}
	isWin, _, _, err := relayHostIsWindows(ctx, connName)
	if err != nil {
		return err
	}
	rawBytes, err := base64.StdEncoding.DecodeString(data.Data64)
	if err != nil {
		return fmt.Errorf("invalid base64 data: %w", err)
	}
	opts := data.Info.Opts
	if opts == nil {
		opts = &wshrpc.FileOpts{}
	}
	normPath := normalizeRelayDisplayPath(data.Info.Path, isWin)
	dir, base, err := splitRelayDirAndBase(normPath, isWin)
	if err != nil {
		return err
	}

	// Staged multi-chunk upload path (.termove-upload-<uuid>.part)
	if isStagingPartName(base) && opts.ExpectedSHA256 == "" {
		key := relayUploadKey(connName, normPath)
		if !opts.Append {
			if len(rawBytes) > filework.MaxChunkBytes {
				return fmt.Errorf("staging chunk exceeds relay chunk limit")
			}
			beginResp, bErr := relayconn.RequestFiles(ctx, connName, "", filework.Request{
				Op:             "upload_begin",
				Dir:            dir,
				Name:           base,
				Data64:         data.Data64,
				ConflictPolicy: "overwrite",
				Confirmed:      true,
			})
			if bErr != nil {
				return bErr
			}
			beginRes, bErr := decodeRelayData[filework.UploadResult](beginResp)
			if bErr != nil {
				return bErr
			}
			relayUploadsMu.Lock()
			relayActiveUploads[key] = &relayStagedUpload{
				dir:      dir,
				uploadID: beginRes.UploadID,
				written:  int64(len(rawBytes)),
			}
			relayUploadsMu.Unlock()
			return nil
		}

		relayUploadsMu.Lock()
		active := relayActiveUploads[key]
		var curOffset int64
		var uploadID string
		if active != nil {
			curOffset = active.written
			uploadID = active.uploadID
		}
		relayUploadsMu.Unlock()
		if active == nil {
			return fmt.Errorf("staged relay upload session not found for %q", normPath)
		}
		chunkResp, cErr := relayconn.RequestFiles(ctx, connName, "", filework.Request{
			Op:        "upload_chunk",
			Dir:       dir,
			UploadID:  uploadID,
			Offset:    curOffset,
			Data64:    data.Data64,
			Confirmed: true,
		})
		if cErr != nil {
			if strings.Contains(cErr.Error(), "401") {
				relayUploadsMu.Lock()
				delete(relayActiveUploads, key)
				relayUploadsMu.Unlock()
			}
			return cErr
		}
		chunkRes, cErr := decodeRelayData[filework.UploadResult](chunkResp)
		if cErr != nil {
			return cErr
		}
		relayUploadsMu.Lock()
		if st := relayActiveUploads[key]; st != nil && st.uploadID == uploadID {
			st.written = chunkRes.Written
		}
		relayUploadsMu.Unlock()
		return nil
	}

	// Optimistic concurrency text save
	if opts.ExpectedSHA256 != "" && len(rawBytes) <= filework.MaxTextPreviewBytes && utf8.Valid(rawBytes) && strings.IndexByte(string(rawBytes), 0) < 0 {
		resp, sErr := relayconn.RequestFiles(ctx, connName, "", filework.Request{
			Op:             "save",
			Path:           relayRequestPath(normPath),
			Text:           string(rawBytes),
			ExpectedSHA256: opts.ExpectedSHA256,
			Confirmed:      true,
		})
		if sErr != nil {
			return sErr
		}
		saveRes, sErr := decodeRelayData[filework.SaveResult](resp)
		if sErr != nil {
			return sErr
		}
		if saveRes.Conflict {
			return fmt.Errorf("file changed since editing began")
		}
		return nil
	}

	if opts.ExpectedSHA256 != "" {
		existing, statErr := relayStat(ctx, connName, normPath)
		if statErr != nil {
			return statErr
		}
		if opts.ExpectedSHA256 == "absent" {
			if !existing.NotFound {
				return fmt.Errorf("file changed since editing began")
			}
			return relayUploadCompleteBuffer(ctx, connName, dir, base, rawBytes, false)
		}
		if existing.NotFound {
			return fmt.Errorf("file changed since editing began")
		}
		curData, readErr := relayReadData(ctx, connName, normPath, nil)
		if readErr != nil {
			return readErr
		}
		curRaw, _ := base64.StdEncoding.DecodeString(curData.Data64)
		sum := sha256.Sum256(curRaw)
		if hex.EncodeToString(sum[:]) != opts.ExpectedSHA256 {
			return fmt.Errorf("file changed since editing began")
		}
		return relayUploadCompleteBuffer(ctx, connName, dir, base, rawBytes, true)
	}

	if opts.Append {
		existing, statErr := relayStat(ctx, connName, normPath)
		if statErr != nil {
			return statErr
		}
		var combined []byte
		if !existing.NotFound {
			curData, rErr := relayReadData(ctx, connName, normPath, nil)
			if rErr != nil {
				return rErr
			}
			curRaw, _ := base64.StdEncoding.DecodeString(curData.Data64)
			combined = append(combined, curRaw...)
		}
		combined = append(combined, rawBytes...)
		return relayUploadCompleteBuffer(ctx, connName, dir, base, combined, true)
	}

	return relayUploadCompleteBuffer(ctx, connName, dir, base, rawBytes, true)
}

func relayMkdir(ctx context.Context, connName string, rawPath string) error {
	isWin, _, _, err := relayHostIsWindows(ctx, connName)
	if err != nil {
		return err
	}
	normPath := normalizeRelayDisplayPath(rawPath, isWin)
	resp, err := relayconn.RequestFiles(ctx, connName, "", filework.Request{
		Op:        "mkdir",
		Path:      relayRequestPath(normPath),
		Confirmed: true,
	})
	if err != nil {
		return err
	}
	_, err = decodeRelayData[filework.Entry](resp)
	return err
}

func relayDelete(ctx context.Context, connName string, rawPath string, recursive bool) error {
	isWin, _, _, err := relayHostIsWindows(ctx, connName)
	if err != nil {
		return err
	}
	normPath := normalizeRelayDisplayPath(rawPath, isWin)
	_, base, splitErr := splitRelayDirAndBase(normPath, isWin)
	if splitErr == nil && isStagingPartName(base) {
		key := relayUploadKey(connName, normPath)
		relayUploadsMu.Lock()
		active := relayActiveUploads[key]
		delete(relayActiveUploads, key)
		relayUploadsMu.Unlock()
		if active != nil {
			resp, cErr := relayconn.RequestFiles(ctx, connName, "", filework.Request{
				Op:        "upload_cancel",
				Dir:       active.dir,
				UploadID:  active.uploadID,
				Confirmed: true,
			})
			if cErr != nil {
				return cErr
			}
			_, err = decodeRelayData[filework.UploadResult](resp)
			return err
		}
	}

	info, err := relayStat(ctx, connName, normPath)
	if err != nil {
		return err
	}
	if info.NotFound {
		return nil
	}
	resp, err := relayconn.RequestFiles(ctx, connName, "", filework.Request{
		Op:        "delete",
		Path:      relayRequestPath(normPath),
		Recursive: recursive,
		Confirmed: true,
	})
	if err != nil {
		return err
	}
	if resp.Error != "" {
		if info.IsDir && !recursive {
			return fmt.Errorf(RecursiveRequiredError)
		}
		return errors.New(resp.Error)
	}
	return nil
}

func relayMoveSameHost(ctx context.Context, connName string, srcPath, destPath string, destHasSlash bool, opts *wshrpc.FileCopyOpts) error {
	isWin, _, _, err := relayHostIsWindows(ctx, connName)
	if err != nil {
		return err
	}
	overwrite := opts != nil && opts.Overwrite
	normSrc := normalizeRelayDisplayPath(srcPath, isWin)
	normDest := normalizeRelayDisplayPath(destPath, isWin)

	srcDir, srcBase, err := splitRelayDirAndBase(normSrc, isWin)
	if err != nil {
		return err
	}

	// Commit staged upload (.termove-upload-<uuid>.part -> final target) directly
	if isStagingPartName(srcBase) {
		key := relayUploadKey(connName, normSrc)
		relayUploadsMu.Lock()
		active := relayActiveUploads[key]
		delete(relayActiveUploads, key)
		relayUploadsMu.Unlock()
		if active != nil {
			destDir, destBase, dErr := splitRelayDirAndBase(normDest, isWin)
			if dErr != nil {
				return dErr
			}
			if destDir == active.dir {
				policy := ""
				if overwrite {
					policy = "overwrite"
				}
				resp, cErr := relayconn.RequestFiles(ctx, connName, "", filework.Request{
					Op:             "upload_commit",
					Dir:            active.dir,
					UploadID:       active.uploadID,
					Name:           destBase,
					Size:           active.written,
					ConflictPolicy: policy,
					Confirmed:      true,
				})
				if cErr != nil {
					_, _ = relayconn.RequestFiles(context.Background(), connName, "", filework.Request{
						Op:        "upload_cancel",
						Dir:       active.dir,
						UploadID:  active.uploadID,
						Confirmed: true,
					})
					return cErr
				}
				commitRes, decErr := decodeRelayData[filework.UploadResult](resp)
				if decErr != nil {
					_, _ = relayconn.RequestFiles(context.Background(), connName, "", filework.Request{
						Op:        "upload_cancel",
						Dir:       active.dir,
						UploadID:  active.uploadID,
						Confirmed: true,
					})
					return decErr
				}
				if commitRes.Exists {
					_, _ = relayconn.RequestFiles(context.Background(), connName, "", filework.Request{
						Op:        "upload_cancel",
						Dir:       active.dir,
						UploadID:  active.uploadID,
						Confirmed: true,
					})
					return fmt.Errorf(OverwriteRequiredError, normDest)
				}
				return nil
			}
		}
	}

	if destStat, dErr := relayStat(ctx, connName, normDest); dErr == nil && !destStat.NotFound && destStat.IsDir || destHasSlash {
		if strings.HasSuffix(normDest, "/") {
			normDest += srcBase
		} else {
			normDest += "/" + srcBase
		}
	}
	destDir, destBase, err := splitRelayDirAndBase(normDest, isWin)
	if err != nil {
		return err
	}
	if srcDir == destDir {
		if existing, eErr := relayStat(ctx, connName, normDest); eErr == nil && !existing.NotFound {
			if existing.IsDir {
				return fmt.Errorf("destination %q is a directory", normDest)
			}
			if !overwrite && !(isWin && strings.EqualFold(srcBase, destBase)) {
				return fmt.Errorf(OverwriteRequiredError, normDest)
			}
			if overwrite && !(isWin && strings.EqualFold(srcBase, destBase)) {
				if delErr := relayDelete(ctx, connName, normDest, false); delErr != nil {
					return delErr
				}
			}
		}
		resp, rErr := relayconn.RequestFiles(ctx, connName, "", filework.Request{
			Op:        "rename",
			Path:      relayRequestPath(normSrc),
			NewName:   destBase,
			Confirmed: true,
		})
		if rErr != nil {
			return rErr
		}
		_, err = decodeRelayData[filework.Entry](resp)
		return err
	}

	srcStat, err := relayStat(ctx, connName, normSrc)
	if err != nil {
		return err
	}
	if srcStat.NotFound {
		return os.ErrNotExist
	}
	if srcStat.IsDir {
		return fmt.Errorf("moving directories across directories on personal relay is not supported")
	}
	readData, err := relayReadData(ctx, connName, normSrc, nil)
	if err != nil {
		return err
	}
	rawBytes, _ := base64.StdEncoding.DecodeString(readData.Data64)
	if err := relayUploadCompleteBuffer(ctx, connName, destDir, destBase, rawBytes, overwrite); err != nil {
		return err
	}
	return relayDelete(ctx, connName, normSrc, false)
}

func relayJoin(ctx context.Context, connName string, basePath string, parts ...string) (*wshrpc.FileInfo, error) {
	isWin, _, _, err := relayHostIsWindows(ctx, connName)
	if err != nil {
		return nil, err
	}
	curInfo, err := relayStat(ctx, connName, basePath)
	if err != nil {
		return nil, err
	}
	cur := curInfo.Path
	for _, p := range parts {
		trimmed := strings.TrimSpace(strings.ReplaceAll(p, `\`, "/"))
		if trimmed == "" || trimmed == "." {
			continue
		}
		if isWin && isWindowsSftpPath(trimmed) {
			cur = normalizeWindowsDisplayPath(trimmed)
			continue
		}
		if !isWin && strings.HasPrefix(trimmed, "/") {
			cur = path.Clean(trimmed)
			continue
		}
		if cur == "/" {
			cur = "/" + strings.TrimLeft(trimmed, "/")
		} else if strings.HasSuffix(cur, "/") {
			cur = cur + trimmed
		} else {
			cur = cur + "/" + trimmed
		}
	}
	return relayStat(ctx, connName, cur)
}
