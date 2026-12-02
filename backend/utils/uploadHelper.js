const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { uploadsDir } = require('./storagePath');

/**
 * Create a memory-backed multer uploader that only accepts image files up to 5MB.
 */
function createImageUpload(errorMessage = 'Sirf images allow hain (jpg, png, gif, webp).') {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      const extOk = /jpeg|jpg|png|gif|webp/i.test(path.extname(file.originalname || ''));
      const mimeOk = file.mimetype && file.mimetype.startsWith('image/');
      if (extOk || mimeOk) {
        cb(null, true);
      } else {
        cb(new Error(errorMessage));
      }
    }
  });
}

/**
 * Persist an uploaded image locally (for fast container response) and to GitHub (for permanent serverless storage).
 */
async function persistUploadedFile(file, prefix, db) {
  if (!file || !file.buffer) return null;
  const ext = path.extname(file.originalname || '') || '.jpg';
  const filename = `${prefix}_${Date.now()}${ext}`;

  try {
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    fs.writeFileSync(path.join(uploadsDir, filename), file.buffer);
  } catch (err) {
    console.warn('⚠️ Local upload write warning:', err.message);
  }

  if (db && db.uploadFileToGitHub) {
    await db.uploadFileToGitHub(filename, file.buffer);
  }

  return `/uploads/${filename}`;
}

module.exports = {
  createImageUpload,
  persistUploadedFile
};
