const multer = require('multer');

const ALLOWED = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

// One document, for a case or a matter
module.exports = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => (ALLOWED.includes(file.mimetype)
    ? cb(null, true)
    : cb(new Error('File type not allowed. Supported: PDF, JPG, PNG, DOCX'))),
}).single('file');
