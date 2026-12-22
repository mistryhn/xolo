import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { env } from '../../config/env.js'

const uploadRoot = resolve(process.cwd(), env.UPLOAD_DIR)
const s3Bucket = env.S3_BUCKET

function resolveStoragePath(storageKey: string) {
  const target = resolve(uploadRoot, storageKey)
  if (target !== uploadRoot && !target.startsWith(`${uploadRoot}${sep}`))
    throw new Error('Invalid storage key')
  return target
}

function createS3Client() {
  if (env.STORAGE_DRIVER !== 's3') return null
  return new S3Client({
    region: env.S3_REGION!,
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    ...(env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
      ? {
          credentials: {
            accessKeyId: env.S3_ACCESS_KEY_ID,
            secretAccessKey: env.S3_SECRET_ACCESS_KEY,
          },
        }
      : {}),
  })
}

const s3 = createS3Client()

function isMissingError(error: unknown) {
  if (!error || typeof error !== 'object') return false
  const candidate = error as {
    name?: string
    Code?: string
    $metadata?: { httpStatusCode?: number }
  }
  return (
    candidate.name === 'NoSuchKey' ||
    candidate.name === 'NotFound' ||
    candidate.Code === 'NoSuchKey' ||
    candidate.Code === 'NotFound' ||
    candidate.$metadata?.httpStatusCode === 404
  )
}

export async function ensureStorageReady() {
  if (!s3) await mkdir(uploadRoot, { recursive: true })
}

export async function saveStoredFile(storageKey: string, data: Buffer, contentType?: string) {
  if (s3) {
    await s3.send(
      new PutObjectCommand({
        Bucket: s3Bucket!,
        Key: storageKey,
        Body: data,
        ContentType: contentType,
      }),
    )
    return
  }
  const target = resolveStoragePath(storageKey)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, data)
}

export async function readStoredFile(storageKey: string) {
  if (s3) {
    try {
      const response = await s3.send(
        new GetObjectCommand({
          Bucket: s3Bucket!,
          Key: storageKey,
        }),
      )
      if (!response.Body) return null
      return Buffer.from(await response.Body.transformToByteArray())
    } catch (error) {
      if (isMissingError(error)) return null
      throw error
    }
  }
  try {
    return await readFile(resolveStoragePath(storageKey))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export async function deleteStoredFile(storageKey: string) {
  if (s3) {
    try {
      await s3.send(
        new DeleteObjectCommand({
          Bucket: s3Bucket!,
          Key: storageKey,
        }),
      )
    } catch (error) {
      if (!isMissingError(error)) throw error
    }
    return
  }
  try {
    await unlink(resolveStoragePath(storageKey))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}
