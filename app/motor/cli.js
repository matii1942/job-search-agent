#!/usr/bin/env node
// Uso sin ventana, para desarrollo:  node motor/cli.js --buscar   (datos en ./datos-dev, claves en variables de entorno)
//   JSA_PROVEEDOR=groq GROQ_API_KEY=... GMAIL_USER=... GMAIL_APP_PASSWORD=... node motor/cli.js --buscar
import { join } from 'node:path';
import { crearServicio } from './servicio.js';

const ENV = { api_claude: 'ANTHROPIC_API_KEY', api_gemini: 'GEMINI_API_KEY', api_groq: 'GROQ_API_KEY',
  api_openrouter: 'OPENROUTER_API_KEY', gmail: 'GMAIL_APP_PASSWORD' };
const secretos = { leer: (n) => process.env[ENV[n]] || null, guardar: () => { throw new Error('en la CLI las claves van por variables de entorno'); } };
const servicio = crearServicio({ datos: process.env.JSA_DATOS || join(process.cwd(), 'datos-dev'), secretos });

const args = process.argv.slice(2);
if (args.includes('--estado')) {
  console.log(JSON.stringify(servicio.estado(), null, 2));
} else if (args.includes('--buscar')) {
  const cfg = servicio.leerCfg();
  if (process.env.JSA_PROVEEDOR) cfg.proveedor = process.env.JSA_PROVEEDOR;
  if (process.env.GMAIL_USER) cfg.gmailUser = process.env.GMAIL_USER;
  servicio.guardarCfg(cfg);
  await servicio.buscar(null, console.log);
} else {
  console.log('Uso: node motor/cli.js --buscar | --estado');
}
