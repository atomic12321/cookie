import { readdir, readFile, stat, mkdir, writeFile } from 'fs/promises';
import path from 'path';

const ROOT = process.cwd();
const DOCS = path.join(ROOT, 'docs');
const OUTPUT = path.join(DOCS, 'cookie-single.html');

const mimeTypes: Record<string, string> = {
  '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.ogg': 'audio/ogg', '.ttf': 'font/ttf', '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

function mime(file: string): string {
  return mimeTypes[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

async function filesIn(directory: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) out.push(...await filesIn(full));
    else out.push(full);
  }
  return out;
}

async function assetDataMap(): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  for (const file of await filesIn(DOCS)) {
    const rel = path.relative(DOCS, file).split(path.sep).join('/');
    if (rel === 'cookie-single.html') continue;
    const info = await stat(file);
    if (info.size > 8 * 1024 * 1024) continue;
    const buffer = await readFile(file);
    map[rel] = `data:${mime(file)};base64,${buffer.toString('base64')}`;
  }
  return map;
}

function escapeScript(script: string): string {
  return script.replace(/<\/script/gi, '<\\/script');
}

async main().catch(error => {
  console.error(error);
  process.exit(1);
});

async function main(): Promise<void> {
  const indexPath = path.join(DOCS, 'index.html');
  let html = await readFile(indexPath, 'utf8');

  const assets = await assetDataMap();
  const assetJson = JSON.stringify(assets).replace(/<\/script/gi, '<\\/script');

  const injector = `<script>
(() => {
  const assets = ${assetJson};
  const fileUrl = (url) => {
    try {
      const clean = String(url).split('?')[0].replace(/^\.\/+/, '').replace(/^(?:\.\.\/)+/, '');
      if (clean && assets[clean]) return assets[clean];
    } catch (_) {}
    return url;
  };

  const originalImage = window.Image;
  window.Image = function(width, height) {
    const image = originalImage ? new originalImage(width, height) : document.createElement('img');
    const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (descriptor) {
      Object.defineProperty(image, 'src', {
        configurable: true,
        enumerable: true,
        get: descriptor.get,
        set: function(value) { descriptor.set.call(this, fileUrl(value)); }
      });
    }
    return image;
  };
  if (originalImage) window.Image.prototype = originalImage.prototype;

  const originalSetAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function(name, value) {
    if ((name === 'src' || name === 'href') && typeof value === 'string') value = fileUrl(value);
    return originalSetAttribute.call(this, name, value);
  };

  const cssUrl = /url\((['"]?)([^)'\"]+)\1\)/gi;
  const rewriteCssUrls = (css) => css.replace(cssUrl, (match, quote, url) => {
    if (/^(data:|https?:|blob:|\/\/)/i.test(url)) return match;
    return `url(${quote}${fileUrl(url)}${quote})`;
  });

  const originalCreateElement = document.createElement.bind(document);
})();
</script>`;

  html = html
    .replace(/<link\b[^>]*href=["']([^"']+)\.css[^"']*["'][^>]*>/gi, (match, base) => {
      const rel = `${base}.css`.replace(/^\.\/+/, '');
      if (!assets[rel]) return '';
      return `<style>${rewriteCssForInline(assets[rel], rel)}</style>`;
    })
    .replace(/<script\b[^>]*src=["']([^"']+)\.js[^"']*["'][^>]*><\/script>/gi, (match, base) => {
      const rel = `${base}.js`.replace(/^\.\/+/, '');
      return assets[rel] ? '' : match;
    })
    .replace('<head>', `<head>${injector}`);

  // Inline the main JS and known scripts after the asset injector.
  const inlineScripts = ['base64.js', 'main.js', 'excanvas.compiled.js', 'minigameGarden.js', 'minigameGrimoire.js', 'minigamePantheon.js', 'minigameMarket.js'];
  for (const rel of inlineScripts) {
    if (!assets[rel]) continue;
    const dataUrl = assets[rel];
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const script = Buffer.from(base64, 'base64').toString('utf8');
    html = html.replace(new RegExp(`<script\\b[^>]*src=["']${escapeRegex(rel)}(?:\\?[^"']*)?["'][^>]*><\\/script>`, 'i'), `<script>\n${escapeScript(script)}\n</script>`);
  }

  // Replace remaining simple external references with data URLs.
  for (const [rel, dataUrl] of Object.entries(assets)) {
    const quoted = rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    html = html.replace(new RegExp(`(["'(=])(?:\\.?\\.?\\/)?${quoted}(?=["')])`, 'g'), `$1${dataUrl}`);
  }

  // Automatically load the three bundled mods after Cookie Clicker initializes.
  const mods = [
    'mods/Horticookie.js',
    'mods/fortunecookie.js',
    'mods/CookieMonster.js'
  ];

  const modScripts = mods.map(rel => {
    const dataUrl = assets[rel];
    if (!dataUrl) throw new Error(`Missing bundled mod: ${rel}`);
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    return `// ${rel}\n${escapeScript(Buffer.from(base64, 'base64').toString('utf8'))}`;
  }).join('\n\n');

  const autoclickerTemplate = await readFile(path.join(ROOT, 'src', 'autoclicker.html.template.ts'), 'utf8');
  const autoclickerScriptMatch = autoclickerTemplate.match(/<script>([\s\S]*)<\/script>/i);
  const autoclickerScript = autoclickerScriptMatch ? autoclickerScriptMatch[1] : '';

  const standaloneModLoader = `<script>
window.addEventListener('load', () => {
  setTimeout(() => {
    if (typeof Game === 'undefined') return;
    ${mods.map((rel) => `try {\n      const modCode = ${JSON.stringify(decodeAsset(assets[rel]))};\n      (0, eval)(modCode);\n    } catch (error) { console.error('Failed to load ${rel}', error); }`).join('\n    ')}
  }, 500);
});
</script>`;

  html = html.replace('</body>', `<script>\n${escapeScript(modScripts)}\n${escapeScript(autoclickerScript)}\n</script>\n</body>`);

  await mkdir(DOCS, { recursive: true });
  await writeFile(OUTPUT, html, 'utf8');
  console.log(`Created ${path.relative(ROOT, OUTPUT)} (${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} MB)`);
}

function decodeAsset(dataUrl: string): string {
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64').toString('utf8');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function rewriteCssForInline(cssUrl: string, cssRel: string): string {
  const css = Buffer.from(cssUrl.slice(cssUrl.indexOf(',') + 1), 'base64').toString('utf8');
  const cssDir = path.posix.dirname(cssRel);
  return css.replace(/url\(([^)]+)\)/gi, (match, raw) => {
    const url = raw.replace(/["']/g, '').trim();
    if (/^(data:|https?:|\/\/)/i.test(url)) return match;
    const rel = path.posix.normalize(path.posix.join(cssDir, url));
    return `url(${JSON.stringify(rel)})`;
  });
}
