const { randomBytes, publicEncrypt, privateDecrypt, createCipheriv, createDecipheriv, constants } = require('node:crypto');
const { gzipSync, gunzipSync } = require('node:zlib');

const format = 'yoogi-backup-rsa-oaep-aes-256-gcm-v1';
const keyOptions = key => ({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' });

function encryptBackup(backup, publicKey) {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(gzipSync(JSON.stringify(backup))), cipher.final()]);
  return {
    format,
    key: publicEncrypt(keyOptions(publicKey), key).toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: ciphertext.toString('base64')
  };
}

function decryptBackup(backup, privateKey) {
  if (backup.format !== format) throw new Error('Unsupported encrypted backup format.');
  const key = privateDecrypt(keyOptions(privateKey), Buffer.from(backup.key, 'base64'));
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(backup.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(backup.tag, 'base64'));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(backup.data, 'base64')), decipher.final()]);
  return JSON.parse(gunzipSync(plaintext));
}

module.exports = { encryptBackup, decryptBackup };
