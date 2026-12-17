// icons.js
// Ícones de linha (Lucide, ISC) desenhados a partir do sprite em index.html.
// Tamanho e traço vêm do CSS (.icon), para serem iguais em toda a app.

const SVG_NS = "http://www.w3.org/2000/svg";

/** Cria um <svg class="icon"> com o símbolo `#i-<name>`. Decorativo: o texto ao lado dá o nome. */
export function icon(name, className = "") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", className ? `icon ${className}` : "icon");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

/** O mesmo ícone em texto HTML, para os sítios que montam a tabela com strings. */
export function iconHtml(name, className = "") {
  const cls = className ? `icon ${className}` : "icon";
  return `<svg class="${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
}

/** Troca o ícone de um <svg class="icon"> que já existe. */
export function setIcon(svg, name) {
  svg?.querySelector("use")?.setAttribute("href", `#i-${name}`);
}
