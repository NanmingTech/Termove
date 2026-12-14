// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { setWpsRpcClient, wpsReconnectHandler } from "@/app/store/wps";
import { TabClient } from "@/app/store/tabrpcclient";
import { makeTabRouteId, WshRouter } from "@/app/store/wshrouter";
import { getWSServerEndpoint } from "@/util/endpoints";
import { addWSReconnectHandler, globalWS, initGlobalWS, WSControl } from "./ws";
import { DefaultRouter, setDefaultRouter } from "./wshrpcutil-base";

let TabRpcClient: TabClient;
const registeredTabRoutes = new Map<string, TabClient>();

function registerTabRpcRoute(tabId: string) {
    if (!tabId || !DefaultRouter || registeredTabRoutes.has(tabId)) {
        return;
    }
    const routeId = makeTabRouteId(tabId);
    const client = new TabClient(routeId, tabId);
    registeredTabRoutes.set(tabId, client);
    DefaultRouter.registerRoute(routeId, client);
}

function unregisterTabRpcRoute(tabId: string) {
    if (!tabId || !registeredTabRoutes.has(tabId)) {
        return;
    }
    registeredTabRoutes.delete(tabId);
    DefaultRouter?.unregisterRoute(makeTabRouteId(tabId));
}

function initWshrpc(routeId: string): WSControl {
    const router = new WshRouter(new UpstreamWshRpcProxy());
    setDefaultRouter(router);
    const handleFn = (event: WSEventType) => {
        DefaultRouter.recvRpcMessage(event.data);
    };
    initGlobalWS(getWSServerEndpoint(), routeId, handleFn);
    globalWS.connectNow("connectWshrpc");
    TabRpcClient = new TabClient(routeId);
    setWpsRpcClient(TabRpcClient);
    DefaultRouter.registerRoute(TabRpcClient.routeId, TabRpcClient);
    addWSReconnectHandler(() => {
        DefaultRouter.reannounceRoutes();
    });
    addWSReconnectHandler(wpsReconnectHandler);
    return globalWS;
}

class UpstreamWshRpcProxy implements AbstractWshClient {
    recvRpcMessage(msg: RpcMessage): void {
        const wsMsg: WSRpcCommand = { wscommand: "rpc", message: msg };
        globalWS?.pushMessage(wsMsg);
    }
}

export { DefaultRouter, initWshrpc, registerTabRpcRoute, TabRpcClient, unregisterTabRpcRoute };
export { initElectronWshrpc, sendRpcCommand, sendRpcResponse, shutdownWshrpc } from "./wshrpcutil-base";
