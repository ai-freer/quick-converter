const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('converter', {
  environment: () => ipcRenderer.invoke('environment'),
  chooseSource: () => ipcRenderer.invoke('choose-source'),
  importFile: file => ipcRenderer.invoke('import-file', webUtils.getPathForFile(file)),
  chooseCover: () => ipcRenderer.invoke('choose-cover'),
  previewFrame: seconds => ipcRenderer.invoke('preview-frame', seconds),
  stepCoverFrame: (seconds, direction) => ipcRenderer.invoke('step-cover-frame', seconds, direction),
  coverFilmstrip: () => ipcRenderer.invoke('cover-filmstrip'),
  chooseFrameCover: seconds => ipcRenderer.invoke('choose-frame-cover', seconds),
  clearCover: () => ipcRenderer.invoke('clear-cover'),
  chooseDirectory: () => ipcRenderer.invoke('choose-directory'),
  useSourceDirectory: () => ipcRenderer.invoke('use-source-directory'),
  plan: options => ipcRenderer.invoke('plan', options),
  export: options => ipcRenderer.invoke('export', options),
  cancel: () => ipcRenderer.invoke('cancel'),
  reveal: () => ipcRenderer.invoke('reveal'),
  revealSource: () => ipcRenderer.invoke('reveal-source'),
  onProgress: callback => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('progress', listener);
    return () => ipcRenderer.removeListener('progress', listener);
  },
});
