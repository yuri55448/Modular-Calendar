import type { App } from "obsidian";
import { normalizePath } from "obsidian";
import { sx as tx } from "../i18n";

/** 完整路徑（桌面版）：/開頭或 C:\ 開頭；其他視為 vault 內的相對路徑 */
const isAbs = (p: string) => /^([A-Za-z]:[\\/]|\/)/.test(p);
const nodeFs = () => {
  const req = (window as unknown as { require?: (m: string) => any }).require; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!req) throw new Error(tx("手機版只能使用 vault 內的相對路徑"));
  return { fs: req("fs"), path: req("path") }; // eslint-disable-line @typescript-eslint/no-unsafe-return
};

export async function readLangFile(app: App, p: string): Promise<string> {
  if (isAbs(p)) return (await nodeFs().fs.promises.readFile(p, "utf8")) as string;
  const np = normalizePath(p);
  if (!(await app.vault.adapter.exists(np))) throw new Error(tx("找不到檔案：{0}", p));
  return app.vault.adapter.read(np);
}

export async function writeLangFile(app: App, p: string, text: string): Promise<void> {
  if (isAbs(p)) {
    const { fs, path } = nodeFs();
    await fs.promises.mkdir(path.dirname(p), { recursive: true });
    await fs.promises.writeFile(p, text, "utf8");
    return;
  }
  const np = normalizePath(p);
  const dir = np.includes("/") ? np.slice(0, np.lastIndexOf("/")) : "";
  if (dir && !(await app.vault.adapter.exists(dir))) await app.vault.adapter.mkdir(dir);
  await app.vault.adapter.write(np, text);
}

export const baseName = (p: string) => (p.split(/[\\/]/).pop() ?? p).replace(/\.json$/i, "");
