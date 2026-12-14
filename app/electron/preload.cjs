// Puente minimo y seguro entre la ventana (React) y el proceso principal.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jsa', {
  llamar: (nombre, datos) => ipcRenderer.invoke('jsa', nombre, datos),
  abrir: (url) => ipcRenderer.invoke('abrir', url),
  abrirDatos: () => ipcRenderer.invoke('abrirDatos'),
  elegirCarpeta: () => ipcRenderer.invoke('elegirCarpeta'),
});
