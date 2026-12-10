#!/usr/bin/env node
// Genera la lista pública de prácticas a partir de los datos abiertos de JobIn (/datos/practicas-2027.json).
//
//   node scripts/generar.mjs <datos.json> <carpeta>
//
// Escribe README.md, summer-2027.md, areas/*.md, ciudades/*.md y estado.json en <carpeta>. Si los datos no son
// válidos o traen menos de la mitad de ofertas que la vez anterior (estado.json), sale con error y no escribe nada:
// así la tarea semanal falla, GitHub avisa por correo y la lista publicada se queda como estaba.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const WEB = "https://joinjobin.es";
const CAMPANA = "utm_source=github&utm_medium=social&utm_campaign=lista-github&utm_content=enl_github_lista";
const MAX_README = 200;          // filas como mucho en el README
const MAX_SUMMER_README = 120;   // de ellas, Summer Internships en España
const DIAS_PRONTO = 30;          // «cierran pronto»: plazo en los próximos 30 días
const MIN_CIUDAD = 10;           // ciudades con archivo propio; el resto, en ciudades/otras-ciudades.md

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];

function fallar(motivo) {
  console.error(`No se publica: ${motivo}`);
  process.exit(1);
}

const miles = (x) => String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const slug = (t) => String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sin-nombre";
const diaDe = (iso) => String(iso ?? "").slice(0, 10);
const fechaLarga = (iso) => {
  const [a, m, d] = diaDe(iso).split("-").map(Number);
  return `${d} de ${MESES[m - 1]} de ${a}`;
};
const fechaCorta = (iso) => {
  const [a, m, d] = diaDe(iso).split("-").map(Number);
  return `${d} ${MESES_CORTOS[m - 1]} ${a}`;
};
const celda = (t) => String(t ?? "").replace(/[\r\n]+/g, " ").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
const enlace = (url) => `${url}${url.includes("?") ? "&" : "?"}${CAMPANA}`;
const lugar = (o) => o.ciudad ?? o.pais ?? "Sin indicar";

/* ---------------------------------------------------------------- datos */

const [entrada, salida = "."] = process.argv.slice(2);
if (!entrada) fallar("falta el archivo de datos (node scripts/generar.mjs <datos.json> <carpeta>)");

let datos;
try {
  datos = JSON.parse(readFileSync(entrada, "utf8"));
} catch (e) {
  fallar(`los datos no se pueden leer (${e.message})`);
}
if (!datos || !Array.isArray(datos.ofertas)) fallar("los datos no traen la lista de ofertas");
if (datos.total !== datos.ofertas.length) fallar(`el total (${datos.total}) no coincide con la lista (${datos.ofertas.length})`);
if (!datos.ofertas.length) fallar("la lista está vacía");
if (!/^\d{4}-\d{2}-\d{2}/.test(String(datos.actualizada ?? ""))) fallar("falta la fecha de actualización");
for (const o of datos.ofertas) {
  if (typeof o?.empresa !== "string" || typeof o.puesto !== "string" || typeof o.url !== "string"
    || !o.url.startsWith(`${WEB}/practicas/`)) {
    fallar(`una oferta no tiene la forma esperada: ${JSON.stringify(o).slice(0, 200)}`);
  }
}

const anterior = (() => {
  try { return JSON.parse(readFileSync(join(salida, "estado.json"), "utf8")); } catch { return null; }
})();
if (anterior?.total && datos.total < anterior.total / 2) {
  fallar(`hoy hay ${datos.total} ofertas y la vez anterior ${anterior.total}: menos de la mitad`);
}

/* --------------------------------------------------------------- tablas */

const hoy = diaDe(datos.actualizada);
const limite = new Date(Date.parse(hoy) + DIAS_PRONTO * 864e5).toISOString().slice(0, 10);
const porPlazo = (a, b) => (a.plazo && b.plazo ? a.plazo.localeCompare(b.plazo) : a.plazo ? -1 : b.plazo ? 1 : 0)
  || a.empresa.localeCompare(b.empresa, "es") || a.puesto.localeCompare(b.puesto, "es");

const tabla = (lista) => ["| Empresa | Puesto | Ciudad | Plazo | Ver en JobIn |", "|---|---|---|---|---|",
  ...lista.map((o) => `| ${celda(o.empresa)} | ${celda(o.puesto)} | ${celda(lugar(o))} | ${o.plazo ? fechaCorta(o.plazo) : "—"} | [Ver en JobIn](${enlace(o.url)}) |`),
].join("\n");

const pie = `---

Datos de [JobIn](${WEB}/?${CAMPANA}), con licencia [CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/deed.es):
puedes citarlos y enlazarlos indicando que son de JobIn, sin uso comercial y sin obras derivadas. No se permite copiar
estas prácticas para publicarlas en otra web, app o servicio de empleo o de prácticas
([condiciones de uso](${WEB}/aviso-legal)). Los requisitos de cada práctica y el botón para aplicar
están en su página de JobIn.
`;

const cabecera = `**Actualizada el ${fechaLarga(hoy)}** · se actualiza cada semana.`;

function archivo(titulo, lista, volver = "../README.md") {
  return `# ${titulo}

${cabecera} ${miles(lista.length)} ${lista.length === 1 ? "práctica" : "prácticas"}, ordenadas por plazo.
[← Volver a la lista](${volver})

${tabla(lista)}

${pie}`;
}

const ofertas = [...datos.ofertas].sort(porPlazo);
const espana = ofertas.filter((o) => o.en_espana);
const summer = ofertas.filter((o) => o.summer);
const summerEspana = summer.filter((o) => o.en_espana);
const summerEuropa = summer.filter((o) => !o.en_espana);

const enReadmeSummer = summerEspana.slice(0, MAX_SUMMER_README);
const pronto = ofertas.filter((o) => !enReadmeSummer.includes(o) && o.plazo && o.plazo >= hoy && o.plazo <= limite)
  .slice(0, MAX_README - enReadmeSummer.length);

// Áreas: todas las ofertas, para que cada una esté en algún archivo; las que no tienen área, en «Otras áreas».
const areas = new Map();
for (const o of ofertas) {
  const nombre = o.area ?? "Otras áreas";
  if (!areas.has(nombre)) areas.set(nombre, []);
  areas.get(nombre).push(o);
}
const areasOrden = [...areas.entries()].sort((a, b) => (a[0] === "Otras áreas") - (b[0] === "Otras áreas")
  || b[1].length - a[1].length || a[0].localeCompare(b[0], "es"));

// Ciudades de España con MIN_CIUDAD ofertas o más; las demás, juntas.
const ciudades = new Map();
for (const o of espana) {
  const nombre = o.ciudad ?? "Sin ciudad";
  if (!ciudades.has(nombre)) ciudades.set(nombre, []);
  ciudades.get(nombre).push(o);
}
const grandes = [...ciudades.entries()].filter(([c, l]) => c !== "Sin ciudad" && l.length >= MIN_CIUDAD)
  .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "es"));
const otras = espana.filter((o) => !grandes.some(([c]) => c === (o.ciudad ?? "Sin ciudad")));

/* ------------------------------------------------------------- archivos */

const archivos = new Map();
archivos.set("summer-2027.md", archivo("Summer Internships 2027 en España y Europa", summer));
for (const [nombre, lista] of areasOrden) archivos.set(`areas/${slug(nombre)}.md`, archivo(`Prácticas de ${nombre.toLowerCase()} 2027`, lista));
for (const [nombre, lista] of grandes) archivos.set(`ciudades/${slug(nombre)}.md`, archivo(`Prácticas en ${nombre} 2027`, lista));
if (otras.length) archivos.set("ciudades/otras-ciudades.md", archivo("Prácticas en otras ciudades de España 2027", otras));

const lineaArchivo = (ruta, nombre, n) => `- [${nombre}](${ruta}) (${miles(n)})`;
const readme = `# Prácticas y Summer Internships 2027 en España

**Actualizada el ${fechaLarga(hoy)} · ${miles(datos.total)} prácticas abiertas** (${miles(espana.length)} en España y
${miles(summerEuropa.length)} Summer Internships en el resto de Europa).

Lista de prácticas y Summer Internships 2027 que mantiene [JobIn](${WEB}/?${CAMPANA}), el buscador de prácticas para
universitarios en España. Se actualiza sola cada semana con las ofertas abiertas de las webs de las propias empresas.
En la página de JobIn de cada práctica están los requisitos y el botón para aplicar.

*Summer internships 2027 in Spain and Europe, updated weekly by JobIn.*

## Summer Internships 2027 en España

${enReadmeSummer.length ? tabla(enReadmeSummer) : "Ahora mismo no hay ninguno abierto."}
${summerEspana.length > enReadmeSummer.length ? `\nY ${miles(summerEspana.length - enReadmeSummer.length)} más en [summer-2027.md](summer-2027.md).\n` : ""}
Los Summer Internships de toda Europa, en [summer-2027.md](summer-2027.md) (${miles(summer.length)}).

## Cierran pronto

Prácticas con el plazo en los próximos ${DIAS_PRONTO} días.

${pronto.length ? tabla(pronto) : "Ahora mismo no hay ninguna."}

## Todas, por área

${areasOrden.map(([nombre, lista]) => lineaArchivo(`areas/${slug(nombre)}.md`, nombre, lista.length)).join("\n")}

## Todas, por ciudad

${grandes.map(([nombre, lista]) => lineaArchivo(`ciudades/${slug(nombre)}.md`, nombre, lista.length)).join("\n")}
${otras.length ? lineaArchivo("ciudades/otras-ciudades.md", "Otras ciudades de España", otras.length) : ""}

## Sobre esta lista

- La genera JobIn cada semana a partir de sus [datos abiertos](${WEB}/datos/practicas-2027.json). No hace falta
  mandar cambios: si ves un error, abre un *issue*.
- Solo hay prácticas que siguen abiertas. Las cerradas desaparecen en la siguiente actualización.

${pie}`;
archivos.set("README.md", readme);

// Todo listo: ahora sí se borra lo generado la vez anterior y se escribe lo nuevo.
for (const carpeta of ["areas", "ciudades"]) rmSync(join(salida, carpeta), { recursive: true, force: true });
for (const [ruta, texto] of archivos) {
  const destino = join(salida, ruta);
  const dir = destino.slice(0, destino.lastIndexOf("/"));
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(destino, texto);
}
writeFileSync(join(salida, "estado.json"), `${JSON.stringify({ actualizada: datos.actualizada, total: datos.total }, null, 2)}\n`);
console.log(`Lista generada: ${datos.total} prácticas, ${enReadmeSummer.length + pronto.length} en el README, ${archivos.size} archivos.`);
