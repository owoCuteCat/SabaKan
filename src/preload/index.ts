/**
 * 画面とメインプロセスの橋渡し。
 * sandbox を有効にしているので、ここでは 'electron' 以外の Node モジュールを読み込まない。
 */
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { IPC, type SabakanApi, type Unsubscribe } from '../shared/ipc'

/** メインからのお知らせを受け取る。戻り値を呼ぶと受け取りをやめる */
function subscribe<A extends unknown[]>(
  channel: string,
  listener: (...args: A) => void
): Unsubscribe {
  const handler = (_event: IpcRendererEvent, ...args: unknown[]): void => listener(...(args as A))
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.off(channel, handler)
  }
}

const api: SabakanApi = {
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    update: (patch) => ipcRenderer.invoke(IPC.settingsUpdate, patch)
  },
  app: {
    getInfo: () => ipcRenderer.invoke(IPC.appGetInfo),
    copyText: (text) => ipcRenderer.invoke(IPC.appCopyText, text),
    openExternal: (page) => ipcRenderer.invoke(IPC.appOpenExternal, page),
    pathForFile: (file) => webUtils.getPathForFile(file),
    showSavedFile: (path) => ipcRenderer.invoke(IPC.appShowSavedFile, path)
  },
  system: {
    getInfo: () => ipcRenderer.invoke(IPC.systemGetInfo)
  },
  versions: {
    list: (type) => ipcRenderer.invoke(IPC.versionsList, type)
  },
  servers: {
    list: () => ipcRenderer.invoke(IPC.serversList),
    create: (options) => ipcRenderer.invoke(IPC.serversCreate, options),
    start: (id) => ipcRenderer.invoke(IPC.serversStart, id),
    stop: (id) => ipcRenderer.invoke(IPC.serversStop, id),
    sendCommand: (id, command) => ipcRenderer.invoke(IPC.serversSendCommand, id, command),
    getLogs: (id) => ipcRenderer.invoke(IPC.serversGetLogs, id),
    openPath: (id, target) => ipcRenderer.invoke(IPC.serversOpenPath, id, target),
    remove: (id) => ipcRenderer.invoke(IPC.serversRemove, id),
    getSettings: (id) => ipcRenderer.invoke(IPC.serversGetSettings, id),
    updateSettings: (id, patch) => ipcRenderer.invoke(IPC.serversUpdateSettings, id, patch),
    updateOptions: (id, patch) => ipcRenderer.invoke(IPC.serversUpdateOptions, id, patch),
    useFreePort: (id) => ipcRenderer.invoke(IPC.serversUseFreePort, id),
    setJava: (id, major) => ipcRenderer.invoke(IPC.serversSetJava, id, major),
    checkReach: (id) => ipcRenderer.invoke(IPC.serversCheckReach, id),
    refreshPlayit: (id) => ipcRenderer.invoke(IPC.serversRefreshPlayit, id),
    checkStart: (id) => ipcRenderer.invoke(IPC.serversCheckStart, id)
  },
  modpack: {
    open: () => ipcRenderer.invoke(IPC.modpackOpen)
  },
  backups: {
    list: (id) => ipcRenderer.invoke(IPC.backupsList, id),
    create: (id) => ipcRenderer.invoke(IPC.backupsCreate, id),
    restore: (id, file) => ipcRenderer.invoke(IPC.backupsRestore, id, file),
    remove: (id, file) => ipcRenderer.invoke(IPC.backupsDelete, id, file)
  },
  mods: {
    list: (id) => ipcRenderer.invoke(IPC.modsList, id),
    search: (id, query, offset) => ipcRenderer.invoke(IPC.modsSearch, id, query, offset),
    install: (id, projectId) => ipcRenderer.invoke(IPC.modsInstall, id, projectId),
    installById: (id, modId) => ipcRenderer.invoke(IPC.modsInstallById, id, modId),
    setEnabled: (id, file, enabled) => ipcRenderer.invoke(IPC.modsSetEnabled, id, file, enabled),
    remove: (id, file) => ipcRenderer.invoke(IPC.modsRemove, id, file),
    update: (id) => ipcRenderer.invoke(IPC.modsUpdate, id),
    addFiles: (id) => ipcRenderer.invoke(IPC.modsAddFiles, id),
    addPaths: (id, paths, force) => ipcRenderer.invoke(IPC.modsAddPaths, id, paths, force),
    disableClientOnly: (id, includeKept) =>
      ipcRenderer.invoke(IPC.modsDisableClientOnly, id, includeKept),
    exportPack: (id) => ipcRenderer.invoke(IPC.modsExport, id),
    zip: (id) => ipcRenderer.invoke(IPC.modsZip, id),
    importPack: (id) => ipcRenderer.invoke(IPC.modsImportPack, id)
  },
  update: {
    get: () => ipcRenderer.invoke(IPC.updateGet),
    check: () => ipcRenderer.invoke(IPC.updateCheck),
    download: () => ipcRenderer.invoke(IPC.updateDownload),
    install: () => ipcRenderer.invoke(IPC.updateInstall)
  },
  players: {
    get: (id) => ipcRenderer.invoke(IPC.playersGet, id),
    change: (id, change) => ipcRenderer.invoke(IPC.playersChange, id, change),
    setWhitelist: (id, enabled) => ipcRenderer.invoke(IPC.playersSetWhitelist, id, enabled)
  },
  events: {
    onServerChanged: (listener) => subscribe(IPC.eventServerChanged, listener),
    onServerRemoved: (listener) => subscribe(IPC.eventServerRemoved, listener),
    onServerLog: (listener) => subscribe(IPC.eventServerLog, listener),
    onCreateProgress: (listener) => subscribe(IPC.eventCreateProgress, listener),
    onUpdateStatus: (listener) => subscribe(IPC.eventUpdateStatus, listener)
  }
}

contextBridge.exposeInMainWorld('sabakan', api)
