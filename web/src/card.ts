// Renders a shareable 1080x1350 roast card to a PNG blob.
type CardInput = {
  reg: string; make: string; model: string; colour: string; year: number | null;
  heap_score: number; ulez: string; image_url: string | null;
  roast: { headline: string; lines: string[]; verdict: string };
};

const W = 1080, H = 1350;
const title = (s: string) => s?.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number, maxLines: number) {
  const words = text.split(" ");
  let line = "", lines = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxW && line) {
      if (lines === maxLines - 1) { ctx.fillText(line + "…", x, y); return y + lh; }
      ctx.fillText(line, x, y); y += lh; lines++; line = words[i];
    } else line = test;
  }
  if (line) { ctx.fillText(line, x, y); y += lh; }
  return y;
}

export async function renderCard(r: CardInput): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#120f0d"; ctx.fillRect(0, 0, W, H);

  // Picture
  const picH = 720;
  try {
    if (!r.image_url) throw new Error();
    const img = await loadImage(r.image_url);
    const s = Math.max(W / img.width, picH / img.height);
    ctx.drawImage(img, (W - img.width * s) / 2, (picH - img.height * s) / 2, img.width * s, img.height * s);
  } catch {
    const g = ctx.createLinearGradient(0, 0, W, picH);
    g.addColorStop(0, "#ff5a1f"); g.addColorStop(1, "#e11d48");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, picH);
    ctx.font = "240px serif"; ctx.textAlign = "center"; ctx.fillText("🚗", W / 2, picH / 2 + 80);
  }
  const fade = ctx.createLinearGradient(0, picH - 260, 0, picH);
  fade.addColorStop(0, "rgba(18,15,13,0)"); fade.addColorStop(1, "rgba(18,15,13,1)");
  ctx.fillStyle = fade; ctx.fillRect(0, picH - 260, W, 260);

  // Brand tag
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffd200"; roundRect(ctx, 40, 40, 330, 76, 14); ctx.fill();
  ctx.fillStyle = "#111"; ctx.font = "900 44px system-ui, sans-serif"; ctx.fillText("PLATE ROAST 🔥", 62, 94);

  // ULEZ stamp
  const bad = r.ulez.includes("£");
  ctx.save(); ctx.translate(W - 60, picH - 110); ctx.rotate(-0.06);
  ctx.font = "800 36px system-ui, sans-serif";
  const ulez = `ULEZ: ${bad ? r.ulez : r.ulez}`;
  const uw = ctx.measureText(ulez).width + 40;
  ctx.fillStyle = bad ? "#dc2626" : "#15803d"; roundRect(ctx, -uw, -50, uw, 70, 12); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.textAlign = "right"; ctx.fillText(ulez, -20, -2);
  ctx.restore();

  // Car + score
  ctx.textAlign = "left"; ctx.fillStyle = "#f5efe6";
  ctx.font = "800 54px system-ui, sans-serif";
  wrap(ctx, `${r.year ?? ""} ${title(r.make)} ${title(r.model)}`.trim(), 60, picH + 40, 680, 60, 2);
  ctx.fillStyle = "#a59b8e"; ctx.font = "500 34px system-ui, sans-serif";
  ctx.fillText(`${title(r.colour)} · ${r.reg.slice(0, 4)}•••`, 60, picH + 150);

  ctx.textAlign = "right"; ctx.fillStyle = "#fb3a63"; ctx.font = "900 170px system-ui, sans-serif";
  ctx.fillText(String(r.heap_score), W - 60, picH + 120);
  ctx.fillStyle = "#a59b8e"; ctx.font = "700 34px system-ui, sans-serif";
  ctx.fillText("HEAP SCORE / 100", W - 60, picH + 170);

  // Headline + jokes
  ctx.textAlign = "left"; ctx.fillStyle = "#f5efe6"; ctx.font = "800 50px system-ui, sans-serif";
  let y = wrap(ctx, r.roast.headline, 60, picH + 260, W - 120, 58, 2) + 10;
  ctx.font = "500 36px system-ui, sans-serif"; ctx.fillStyle = "#e8e0d4";
  for (const l of r.roast.lines.slice(0, 2)) {
    ctx.fillText("🔥", 60, y);
    y = wrap(ctx, l, 115, y, W - 175, 46, 3) + 14;
    if (y > H - 110) break;
  }

  ctx.fillStyle = "#a59b8e"; ctx.font = "600 32px system-ui, sans-serif";
  ctx.fillText("Roast your car → plate-roast-kappa.vercel.app", 60, H - 50);

  return await new Promise<Blob>((res) => c.toBlob((b) => res(b!), "image/png"));
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
