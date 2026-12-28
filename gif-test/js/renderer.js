/**
 * renderer.js — DM을 캔버스에 그립니다.
 * 미리보기와 PNG 저장이 이 함수 하나를 함께 쓰기 때문에, 화면과 저장 파일이 항상 같습니다.
 *
 * 그리는 순서: 배경 이미지(고정 문구 포함) → 바뀌는 글자(texts) → 회사 로고
 */
import { assetUrl } from "./templates.js?v=20261223a";
import { GIFEncoder, quantize, applyPalette } from "./gifenc.esm.js";

/** DM 안에 들어가는 회사 로고 모양. car = 로고 그림 안 'CAR' 글자의 위·아래 위치(px) */
export const LOGO_SHAPES = [
  { id: "h", label: "가로형", w: 600, h: 85, car: [22, 68] },
  { id: "brand", label: "브랜드철학", w: 497, h: 202, car: [50, 153] },
  { id: "stack", label: "국문조합", w: 497, h: 262, car: [50, 154], kosdaqMiddle: true },
  { id: "sig", label: "심볼만", w: 496, h: 192, car: [50, 154] }
];
const KOSDAQ = { src: "assets/images/logo/kosdaq.png", w: 82, h: 29 };

const FONT_FAMILY = {
  buri: '"buri", "Noto Serif KR", serif',
  dotum: '"dotum", "Malgun Gothic", sans-serif',
  script: '"Pinyon Script", "Times New Roman", serif',
  suit: '"dm-suit", "SUIT", sans-serif'
};

/** 글꼴마다 실제 파일이 있는 굵기 (tokens.css 의 @font-face 와 같게). 첫 값 = 굵기를 안 적었을 때 쓰는 굵기 */
export const FONT_WEIGHTS = {
  suit: { default: 400, weights: [100, 200, 300, 400, 500, 600, 700, 800, 900] },
  buri: { default: 700, weights: [250, 300, 500, 600, 700] },    // 예전엔 Bold 하나뿐이라 굵기 없는 줄은 Bold 로 그림
  dotum: { default: 500, weights: [250, 300, 500, 600, 700] }    // 예전엔 Medium 하나뿐
};

/** 원하는 굵기와 가장 가까운, 실제로 있는 굵기 */
export function nearestWeight(font, weight) {
  const info = FONT_WEIGHTS[font];
  if (!info) return weight || 400;
  if (!weight) return info.default;
  // 같은 거리면 400 이상은 더 굵은 쪽, 400 미만은 더 가는 쪽 (브라우저 글꼴 고르는 규칙과 같음: 400 → 500)
  const better = (w, best) => {
    const dw = Math.abs(w - weight), db = Math.abs(best - weight);
    return dw < db || (dw === db && (weight >= 400 ? w > best : w < best));
  };
  return info.weights.reduce((best, w) => (better(w, best) ? w : best));
}
const PLACEHOLDER = "rgba(255, 214, 0, 0.65)";
const TOKEN = /\{(\w+)\}/g;

/* 같은 이미지를 두 번 받지 않도록 기억 */
const imageCache = new Map();
export function loadImage(src) {
  if (!imageCache.has(src)) {
    imageCache.set(src, new Promise((resolve, reject) => {
      const image = new Image();
      image.decoding = "async";
      image.onload = () => resolve(image);
      image.onerror = () => { imageCache.delete(src); reject(new Error(`이미지를 불러오지 못했어요: ${src}`)); };
      image.src = src;
    }));
  }
  return imageCache.get(src);
}

const fontSpec = (item, size) => `${nearestWeight(item.font, item.weight)} ${size}px ${FONT_FAMILY[item.font]}`;

async function fontsReady(template) {
  const specs = new Set(template.texts.flatMap(item => [item, item.title].filter(Boolean).map(style => fontSpec(style, style.size))));
  try {
    await Promise.all([...specs].map(spec => document.fonts.load(spec, "가나다 Financial 0123")));
  } catch {
    /* 글꼴을 못 받아도 기본 글꼴로 그립니다 */
  }
}

/** "{customerName} 고객님께" → [{token:"customerName", text:"이윤서"}, {text:" 고객님께"}] */
function splitText(text, values) {
  const parts = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ token: match[1], text: values[match[1]] || "" });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/**
 * 받는 사람(이미지)에서는 비어 있는 표시를 붙은 띄어쓰기와 함께 뺍니다
 * 예) 고객 이름을 비우면 "{customerName} 고객님께" → "고객님께"
 */
function dropEmpty(parts) {
  const out = [];
  parts.forEach((part, i) => {
    if (!part.token || part.text) return out.push(part);
    const next = parts[i + 1];
    if (next && !next.token) parts[i + 1] = { ...next, text: next.text.replace(/^\s+/, "") };
    else if (out.length && !out[out.length - 1].token) out[out.length - 1] = { ...out[out.length - 1], text: out[out.length - 1].text.replace(/\s+$/, "") };
  });
  return out.filter(part => part.token || part.text);
}

function drawText(ctx, item, values, { preview, placeholders }) {
  const split = splitText(item.text, values);
  const parts = (preview ? split : dropEmpty(split)).map(part =>
    part.token && !part.text && preview ? { ...part, text: placeholders[part.token] || part.token, empty: true } : part);
  let size = item.size;
  const spacing = item.letterSpacing || 0;
  const measure = () => {
    ctx.font = fontSpec(item, size);
    return parts.map(part => ctx.measureText(part.text).width + spacing * [...part.text].length);
  };
  let widths = measure();
  let total = widths.reduce((a, b) => a + b, 0);
  // 이름이 길어 자리를 넘치면 글자 크기를 줄입니다
  if (item.maxWidth && total > item.maxWidth) {
    size = Math.max(10, Math.floor(size * item.maxWidth / total));
    widths = measure();
    total = widths.reduce((a, b) => a + b, 0);
  }
  let x = item.align === "center" ? item.x - total / 2 : item.align === "right" ? item.x - total : item.x;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${spacing}px`;
  parts.forEach((part, i) => {
    if (preview && part.empty) {
      ctx.fillStyle = PLACEHOLDER;
      ctx.fillRect(x - 2, item.y - size * 0.62, widths[i] + 4, size * 1.24);
    }
    ctx.fillStyle = item.color || "#000";
    ctx.fillText(part.text, x, item.y);
    x += widths[i];
  });
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
}

/** 이름+직함 묶음이 DM 밖으로 나가지 않게 쓸 수 있는 폭 (정렬 기준점에서 DM 가장자리까지, 여백 24) */
export function groupRoom(item, dmWidth, margin = 24) {
  if (item.align === "right") return item.x - margin;
  if (item.align === "center") return 2 * Math.min(item.x, dmWidth - item.x) - 2 * margin;
  return dmWidth - item.x - margin;
}

/**
 * 이름 + 직함 묶음 (item.title 이 있는 줄)
 * - 직함은 항상 이름 바로 오른쪽, 간격(title.gap)만큼 띄움. 이름 실제 폭을 재서 놓으므로 좌표를 따로 두지 않음
 * - 정렬(left/center/right)과 x·y 는 묶음 전체 기준. y 는 이름 글자의 가운데 높이(다른 줄과 같은 기준)
 * - 두 글자의 기준선(baseline)을 맞추고, 묶음이 groupRoom 보다 길면 이름·직함·간격을 같은 비율로 줄임
 */
function drawGroup(ctx, item, values, { preview, placeholders }, dmWidth) {
  const title = item.title;
  const fill = (text, style) => (preview ? splitText(text, values) : dropEmpty(splitText(text, values))).map(part =>
    (part.token && !part.text && preview ? { ...part, text: placeholders[part.token] || part.token, empty: true, style } : { ...part, style }));
  const parts = [...fill(item.text, item), ...fill(title.text, title)];
  const nameCount = fill(item.text, item).length;
  const measure = k => parts.map(part => {
    ctx.font = fontSpec(part.style, part.style.size * k);
    return ctx.measureText(part.text).width + (part.style.letterSpacing || 0) * k * [...part.text].length;
  });
  const gap = title.gap ?? item.size * 0.25;
  let k = 1;
  let widths = measure(k);
  // 디자인상 넘으면 안 되는 폭(maxGroupWidth)이 있으면 그 안으로, 없으면 DM 가장자리까지
  const room = Math.min(groupRoom(item, dmWidth), item.maxGroupWidth || Infinity);
  const totalOf = (w, scale) => w.reduce((a, b) => a + b, 0) + gap * scale;
  if (totalOf(widths, 1) > room) {
    k = room / totalOf(widths, 1);
    widths = measure(k);
  }
  const total = totalOf(widths, k);
  let x = item.align === "center" ? item.x - total / 2 : item.align === "right" ? item.x - total : item.x;
  // 이름의 가운데 높이가 y 에 오도록 기준선을 구합니다 (예전 'middle' 그리기와 같은 자리)
  ctx.font = fontSpec(item, item.size * k);
  const metrics = ctx.measureText("가");
  const baseline = Number.isFinite(metrics.fontBoundingBoxAscent)
    ? item.y + (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2
    : item.y + item.size * k * 0.35;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  parts.forEach((part, i) => {
    const size = part.style.size * k;
    if (i === nameCount) x += gap * k;   // 이름과 직함 사이
    ctx.font = fontSpec(part.style, size);
    if ("letterSpacing" in ctx) ctx.letterSpacing = `${(part.style.letterSpacing || 0) * k}px`;
    if (preview && part.empty) {
      ctx.fillStyle = PLACEHOLDER;
      ctx.fillRect(x - 2, baseline - size * 0.95, widths[i] + 4, size * 1.24);
    }
    ctx.fillStyle = part.style.color || "#000";
    ctx.fillText(part.text, x, baseline);
    x += widths[i];
  });
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
}

async function drawLogo(ctx, logo, shapeId) {
  const shape = LOGO_SHAPES.find(s => s.id === shapeId) || LOGO_SHAPES[0];
  const carHeight = shape.car[1] - shape.car[0];
  // 묶음 폭 = 로고 + 간격 + KOSDAQ 마크(높이를 'CAR' 글자와 같게)
  const kosdaqWidth = logo.kosdaq ? carHeight * KOSDAQ.w / KOSDAQ.h : 0;
  const gap = logo.kosdaq ? carHeight * 0.3 : 0;
  const scale = Math.min(logo.h / shape.h, logo.w / (shape.w + gap + kosdaqWidth));
  const groupWidth = (shape.w + gap + kosdaqWidth) * scale;
  const logoHeight = shape.h * scale;
  const x = logo.align === "left" ? logo.x : logo.align === "center" ? logo.x + (logo.w - groupWidth) / 2 : logo.x + logo.w - groupWidth;
  const y = logo.valign === "top" ? logo.y : logo.valign === "middle" ? logo.y + (logo.h - logoHeight) / 2 : logo.y + logo.h - logoHeight;
  const [logoImage, kosdaqImage] = await Promise.all([
    loadImage(`assets/images/logo/${logo.color || "blue"}/${shape.id}.png`),
    logo.kosdaq ? loadImage(KOSDAQ.src) : null
  ]);
  ctx.drawImage(logoImage, x, y, shape.w * scale, logoHeight);
  if (kosdaqImage) {
    const ky = shape.kosdaqMiddle ? y + (logoHeight - carHeight * scale) / 2 : y + shape.car[0] * scale;
    ctx.drawImage(kosdaqImage, x + (shape.w + gap) * scale, ky, kosdaqWidth * scale, carHeight * scale);
  }
}

/**
 * DM 한 장을 canvas 에 그립니다.
 * @param {HTMLCanvasElement} canvas
 * @param {object} template  templates.js 가 불러온 템플릿
 * @param {object} values    { customerName, agentName, agentPhone, agentTitle } — withDefaults 를 거친 값
 * @param {object} options   { background, logo, scale, preview, placeholders }
 */
export async function renderDM(canvas, template, values, options) {
  const background = template.backgrounds.find(bg => bg.id === options.background) || template.backgrounds[0];
  // background.src: 관리자 페이지에서 아직 저장 전인 그림을 미리 볼 때만 씁니다 (template.json 에는 저장되지 않음)
  // options.frame: 움짤 저장 때 배경 대신 그릴 프레임 그림
  const [bgImage] = await Promise.all([options.frame || loadImage(background.src || assetUrl(template, background.file)), fontsReady(template)]);
  const { width, height } = template.size;
  const scale = options.scale || bgImage.naturalWidth / width;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bgImage, 0, 0, width, height);
  for (const item of template.texts) {
    if (item.title) drawGroup(ctx, item, values, options, width);
    else drawText(ctx, item, values, options);
  }
  if (template.logo) await drawLogo(ctx, template.logo, options.logo);
  return canvas;
}

/** 받는 DM 이미지의 가로 폭(px) — 세로는 DM마다 배경 비율대로 */
export const OUTPUT_WIDTH = 1000;

export async function renderToBlob(template, values, options) {
  const scale = OUTPUT_WIDTH / template.size.width;   // 배경 그림 크기와 상관없이 가로 1000px
  const canvas = await renderDM(document.createElement("canvas"), template, values, { ...options, scale, preview: false });
  return new Promise((resolve, reject) =>
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error("이미지를 만들지 못했어요"))), "image/jpeg", 0.92));
}

/**
 * 움짤(GIF) 만들기 — 배경에 animation.frames 가 있는 DM 전용 (테스트)
 * 프레임마다 글자를 얹어 그린 뒤, 첫·마지막 프레임 색으로 공통 팔레트(255색)를 만들고
 * 앞 프레임과 같은 점은 투명으로 비워 용량을 줄입니다. (gifenc, MIT)
 */
export async function renderGifBlob(template, values, options) {
  const background = template.backgrounds.find(bg => bg.id === options.background) || template.backgrounds[0];
  const anim = background.animation;
  const scale = OUTPUT_WIDTH / template.size.width;
  const frames = await Promise.all(anim.frames.map(file => loadImage(assetUrl(template, file))));
  const pixels = [];
  let w = 0, h = 0;
  for (const frame of frames) {
    const canvas = await renderDM(document.createElement("canvas"), template, values, { ...options, scale, preview: false, frame });
    w = canvas.width; h = canvas.height;
    pixels.push(canvas.getContext("2d").getImageData(0, 0, w, h).data);
  }
  const sample = new Uint8ClampedArray(pixels[0].length * 2);
  sample.set(pixels[0]); sample.set(pixels[pixels.length - 1], pixels[0].length);
  const palette = quantize(sample, 255);
  const TRANSPARENT = palette.length;
  palette.push([0, 0, 0]);
  const gif = GIFEncoder();
  let prev = null;
  pixels.forEach((data, i) => {
    const index = applyPalette(data, palette.slice(0, TRANSPARENT));
    const delay = (anim.delays && anim.delays[i]) || 100;
    if (!prev) {
      gif.writeFrame(index, w, h, { palette, delay, repeat: 0 });
    } else {
      const out = index.slice();
      for (let p = 0; p < out.length; p++) if (out[p] === prev[p]) out[p] = TRANSPARENT;
      gif.writeFrame(out, w, h, { delay, transparent: true, transparentIndex: TRANSPARENT, dispose: 1 });
    }
    prev = index;
  });
  gif.finish();
  return new Blob([gif.bytes()], { type: "image/gif" });
}
