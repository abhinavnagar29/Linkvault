import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v2 as cloudinary } from 'cloudinary';
import { nanoid } from 'nanoid';
import config from '../config/env.js';
import { HttpError } from '../middleware/errors.js';
import { signFile } from './tokens.js';

const DOWNLOAD_SECONDS = 5 * 60;

export function storageKey(fileName) {
    const ext = path.extname(fileName).replace(/[^.\w]/g, '').slice(0, 12);
    const base = path.basename(fileName, path.extname(fileName)).replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
    return `linkvault/${nanoid(20)}/${base || 'file'}${ext}`;
}

// Every download goes through this server with a link that expires. Cloudinary's own links cannot carry the
// original file name, and this way its addresses stay private too.
export const downloadUrl = (key, name) => `/api/files/${signFile(key, name, DOWNLOAD_SECONDS)}`;

// Cloudinary refuses these because they can carry malware:
// https://cloudinary.com/documentation/ts_why_does_cloudinary_reject_the_file_format_of_some_files_im_uploading
const REFUSED = new Set(`action apk app bat bin cmd com command cpl csh exe gadget inf1 ins inx ipa isu job jse ksh lnk msc msi msp mst osx
    out paf pif prg ps1 reg rgs run sct shb shs u3p vb vbe vbs vbscript workflow ws wsf`.split(/\s+/));

// 'authenticated' assets have no public URL. Reading one needs a signature that expires.
const cloudinaryDriver = {
    name: 'cloudinary',
    async put(key, buffer) {
        const ext = path.extname(key).slice(1).toLowerCase();
        if (REFUSED.has(ext)) throw new HttpError(400, `.${ext} files cannot be shared, for safety reasons`);
        await new Promise((resolve, reject) => {
            cloudinary.uploader.upload_stream(
                { public_id: key, resource_type: 'raw', type: 'authenticated', overwrite: false },
                (error, result) => (error ? reject(new Error(`Cloudinary upload failed: ${error.message}`)) : resolve(result)),
            ).end(buffer);
        });
    },
    async get(key) {
        const url = cloudinary.utils.private_download_url(key, '', {
            resource_type: 'raw', type: 'authenticated', expires_at: Math.floor(Date.now() / 1000) + 60,
        });
        const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
        if (!res.ok) throw new Error(`Could not read stored file (${res.status})`);
        return Buffer.from(await res.arrayBuffer());
    },
    async remove(key, type = 'authenticated') {
        const { result } = await cloudinary.uploader.destroy(key, { resource_type: 'raw', type, invalidate: true });
        if (result !== 'ok' && result !== 'not found') throw new Error(`Cloudinary delete returned "${result}"`);
    },
};

// Local development and tests run without a Cloudinary account.
export const localDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../.uploads');
const localPath = (key) => path.join(localDir, ...key.split('/'));
const localDriver = {
    name: 'local',
    async put(key, buffer) {
        await fs.mkdir(path.dirname(localPath(key)), { recursive: true });
        await fs.writeFile(localPath(key), buffer);
    },
    get: (key) => fs.readFile(localPath(key)),
    remove: (key) => fs.rm(path.dirname(localPath(key)), { recursive: true, force: true }),
};

const { cloudName, apiKey, apiSecret } = config.cloudinary;
const hasCloudinary = Boolean(cloudName && apiKey && apiSecret);
if (hasCloudinary) cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });

// Render's disk is wiped on every restart, so production without Cloudinary shares text only.
const storage = hasCloudinary ? cloudinaryDriver : config.isProduction ? null : localDriver;
export default storage;

// Files uploaded before v2 have a permanent public URL: .../raw/upload/v123/<public_id>
export const legacyPublicId = (url) => {
    const match = /\/raw\/upload\/(?:v\d+\/)?(.+)$/.exec(url || '');
    return match ? decodeURIComponent(match[1]) : null;
};
