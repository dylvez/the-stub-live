import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { Timestamp } from 'firebase/firestore';
import { storage } from './config';
import type { StubPhoto } from '@/types';

export const MAX_PHOTOS = 10;
export const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export interface UploadResult {
  photos: StubPhoto[];
  failedCount: number;
}

/** Resize an image to max 1920px on its longest side and re-encode as JPEG 0.8 quality */
export async function compressImage(file: File): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);

      const MAX = 1920;
      let { width, height } = img;

      if (width > MAX || height > MAX) {
        if (width >= height) {
          height = Math.round((height * MAX) / width);
          width = MAX;
        } else {
          width = Math.round((width * MAX) / height);
          height = MAX;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not get canvas context'));
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Canvas toBlob returned null'));
        },
        'image/jpeg',
        0.8
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to load image'));
    };

    img.src = objectUrl;
  });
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
      const storageRef = ref(storage, storagePath);

      const compressed = await compressImage(input.file);
      await uploadBytes(storageRef, compressed, { contentType: 'image/jpeg' });
      const url = await getDownloadURL(storageRef);

      // Firestore refuses undefined values, so empty fields are left out altogether.
      const caption = input.caption?.trim();
      const alt = input.alt?.trim();
      photos.push({
        url,
        storageRef: storagePath,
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
