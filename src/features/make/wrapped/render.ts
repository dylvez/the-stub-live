// Turning slides into PNG files in the browser, and sharing or saving them.

import { SLIDE_FONTS, SLIDE_HEIGHT, SLIDE_WIDTH, type Slide, type SlideImage } from './draw';
import { zipBytes } from './zip';

export interface RenderedSlide {
  label: string;
  alt: string;
  blob: Blob;
  /** An object URL for the PNG. Revoke it when the slide is thrown away. */
  url: string;
  fileName: string;
}

/**
 * Load a photo so it can be drawn on a slide. The photo is asked for with CORS, because a
 * canvas that has drawn a picture from another site without it cannot be saved. If the photo
 * cannot be loaded that way, this gives null and the slide is drawn without it.
 */
export function loadSlideImage(src: string): Promise<SlideImage | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

export const slideFileName = (year: string, index: number): string =>
  `showbook-wrapped-${year}-${String(index + 1).padStart(2, '0')}.png`;

/** Draw each slide and keep it as a PNG. */
export async function renderSlides(slides: readonly Slide[], year: string): Promise<RenderedSlide[]> {
  await Promise.all(SLIDE_FONTS.map((f) => document.fonts.load(f).catch(() => null)));
  const rendered: RenderedSlide[] = [];
  for (const [index, slide] of slides.entries()) {
    const canvas = document.createElement('canvas');
    canvas.width = SLIDE_WIDTH;
    canvas.height = SLIDE_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot draw the slides.');
    slide.draw(ctx);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('A slide could not be saved as a picture.');
    rendered.push({ label: slide.label, alt: slide.alt, blob, url: URL.createObjectURL(blob), fileName: slideFileName(year, index) });
  }
  return rendered;
}

/** True when this browser can hand picture files to the device's share sheet. */
export function canShareFiles(): boolean {
  try {
    const probe = new File([new Blob(['x'], { type: 'image/png' })], 'a.png', { type: 'image/png' });
    return typeof navigator.canShare === 'function' && navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

/** Save a file to the device through a temporary link. */
export function download(url: string, fileName: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** Every slide in one zip, with a text file of their descriptions for alt text. */
export async function zipSlides(slides: readonly RenderedSlide[]): Promise<Blob> {
  const files = await Promise.all(slides.map(async (s) => ({ name: s.fileName, data: new Uint8Array(await s.blob.arrayBuffer()) })));
  const descriptions = `${slides.map((s, i) => `${i + 1}. ${s.alt}`).join('\n\n')}\n`;
  files.push({ name: 'descriptions.txt', data: new TextEncoder().encode(descriptions) });
  return new Blob([zipBytes(files) as BlobPart], { type: 'application/zip' });
}
