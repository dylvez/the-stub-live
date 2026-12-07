import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { Timestamp } from 'firebase/firestore';
import { storage } from './config';
import type { StubPhoto } from '@/types';
import { fitWithin } from '@/features/journal/lib/photos';

/** A stub holds at most this many photos. firestore.rules enforces the same number. */
export const MAX_PHOTOS = 60;
const FULL_MAX = 1920;
const THUMB_MAX = 480;
export const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export interface UploadResult {
  photos: StubPhoto[];
  failedCount: number;
}

interface Resized {
  blob: Blob;
  width: number;
  height: number;
}

/** Draw a picture no larger than `max` on its longest side and encode it as a JPEG. */
function drawJpeg(source: HTMLImageElement, max: number, quality: number): Promise<Resized> {
  const { width, height } = fitWithin(source.naturalWidth || source.width, source.naturalHeight || source.height, max);
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Could not get canvas context'));
      return;
    }
    ctx.drawImage(source, 0, 0, width, height);
    canvas.toBlob(
      (blob) => {
        if (blob) resolve({ blob, width, height });
        else reject(new Error('Canvas toBlob returned null'));
      },
      'image/jpeg',
      quality,
    );
  });
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(objectUrl); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('Failed to load image')); };
    img.src = objectUrl;
  });
}

/**
 * The two files kept for a photo: the picture itself, at most 1920px on its longest side, and
 * a small one for grids and cards. Both are redrawn on a canvas, which also drops whatever the
 * camera wrote into the file, including where it was taken.
 */
export async function preparePhoto(file: File): Promise<{ full: Resized; thumb: Resized }> {
  const img = await loadImage(file);
  return { full: await drawJpeg(img, FULL_MAX, 0.8), thumb: await drawJpeg(img, THUMB_MAX, 0.7) };
}

/** The longest side of a venue's picture as stored: enough for a venue page's header on a large screen. */
const VENUE_PICTURE_MAX = 1600;

/**
 * A venue's picture ready to send to the admin's function: redrawn no larger than 1600px on
 * its longest side as a JPEG (which also drops whatever the camera wrote into the file,
 * including where it was taken), as base64.
 */
export async function prepareVenuePicture(file: File): Promise<{ data: string; width: number; height: number; bytes: number }> {
  const img = await loadImage(file);
  const { blob, width, height } = await drawJpeg(img, VENUE_PICTURE_MAX, 0.82);
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(new Error('The picture could not be read'));
    reader.readAsDataURL(blob);
  });
  return { data, width, height, bytes: blob.size };
}

/**
 * Where a stub's photos live. The owner's uid is in the path so the storage rules can limit
 * writes to the owner. Photos uploaded before December 2026 are under `stubs/{stubId}/`,
 * which is now read-only.
 */
export function stubPhotoPath(uid: string, stubId: string, fileName: string): string {
  return `users/${uid}/stubs/${stubId}/${fileName}`;
}

/**
 * Upload an array of files to Cloud Storage under users/{uid}/stubs/{stubId}/.
 * Returns a list of StubPhoto objects and a count of any failures.
 */
export interface PhotoInput {
  file: File;
  caption?: string;
  /** Description for screen readers. */
  alt?: string;
}

export async function uploadStubPhotos(
  uid: string,
  stubId: string,
  inputs: PhotoInput[]
): Promise<UploadResult> {
  const photos: StubPhoto[] = [];
  let failedCount = 0;

  for (const input of inputs) {
    try {
      const photoId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const storagePath = stubPhotoPath(uid, stubId, `${photoId}.jpg`);
      const thumbPath = stubPhotoPath(uid, stubId, `${photoId}-t.jpg`);
      const storageRef = ref(storage, storagePath);
      const thumbRef = ref(storage, thumbPath);

      const { full, thumb } = await preparePhoto(input.file);
      // Kept by the browser, not by shared caches: these may be private.
      const metadata = { contentType: 'image/jpeg', cacheControl: 'private, max-age=31536000' };
      await uploadBytes(storageRef, full.blob, metadata);
      await uploadBytes(thumbRef, thumb.blob, metadata);
      const url = await getDownloadURL(storageRef);
      const thumbUrl = await getDownloadURL(thumbRef);

      // Firestore refuses undefined values, so empty fields are left out altogether.
      const caption = input.caption?.trim();
      const alt = input.alt?.trim();
      photos.push({
        url,
        storageRef: storagePath,
        thumbUrl,
        thumbRef: thumbPath,
        width: full.width,
        height: full.height,
        ...(caption ? { caption } : {}),
        ...(alt ? { alt } : {}),
        timestamp: Timestamp.now(),
      });
    } catch (err) {
      console.error('Failed to upload photo:', err);
      failedCount++;
    }
  }

  return { photos, failedCount };
}

/** Delete a single photo from Cloud Storage by its storageRef path */
export async function deleteStubPhoto(storagePath: string): Promise<void> {
  try {
    const storageRef = ref(storage, storagePath);
    await deleteObject(storageRef);
  } catch (err) {
    console.warn('Failed to delete photo from storage:', err);
  }
}
