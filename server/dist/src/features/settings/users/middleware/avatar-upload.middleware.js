import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { httpError } from '../../../../middleware/errors.js';
// โฟลเดอร์เก็บรูปโปรไฟล์ผู้ใช้งาน (แนบไฟล์เข้า server ไม่ใช่ URL ภายนอก)
// แยกโฟลเดอร์ตามแผนกเพื่อให้หาไฟล์ง่าย: storage/avatars/<แผนก>/<ชื่อผู้ใช้>-<userId>.<นามสกุล>
export const avatarDirectory = path.resolve(process.cwd(), 'storage', 'avatars');
mkdirSync(avatarDirectory, { recursive: true });
// ชื่อที่ปลอดภัยสำหรับเป็นชื่อไฟล์/โฟลเดอร์ (ตัดอักขระจัดไฟล์ทิ้ง เก็บตัวอักษร ตัวเลข ขีด _)
function safeSegment(value) {
    return value
        .trim()
        .replace(/[\\/:*?"<>|\s]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 80) || 'unknown';
}
// โฟลเดอร์ย่อยของแผนก (จาก session ของคนอัปโหลด) + ชื่อไฟล์อิงชื่อผู้ใช้ปลายทาง
export function avatarRelativePathOf(department, targetUserId, userName, extension) {
    const departmentFolder = safeSegment(department ?? 'ไม่มีแผนก');
    // ตั้งชื่อไฟล์อิงชื่อผู้ใช้ (เหมือนใบรับรองแพทย์) และคง -<userId> ท้ายชื่อไว้
    // เพื่อให้ avatarUrlOf() หา user id จากชื่อไฟล์เดิมได้ — ระบบยังเสิร์ฟรูปจาก path ในฐานข้อมูล ชื่อไทยจึงไม่กระทบการแสดงผล
    const base = safeSegment(userName ?? '') || `user-${targetUserId}`;
    const fileName = `${base}-${targetUserId}${extension.toLowerCase()}`;
    return path.join(departmentFolder, fileName);
}
const allowedTypes = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
};
const storage = multer.diskStorage({
    destination: (_req, _file, callback) => {
        try {
            // เก็บชั่วคราวในโฟลเดอร์ราก — controller จะย้ายเข้าโฟลเดอร์แผนก + ตั้งชื่อไฟล์ตามผู้ใช้ปลายทาง
            mkdirSync(avatarDirectory, { recursive: true });
            callback(null, avatarDirectory);
        }
        catch (error) {
            callback(error, '');
        }
    },
    filename: (_req, file, callback) => {
        try {
            callback(null, `tmp-${Date.now()}-${Math.round(Math.random() * 1e6)}${path.extname(file.originalname).toLowerCase()}`);
        }
        catch (error) {
            callback(error, '');
        }
    },
});
export const avatarUpload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, callback) => {
        const extension = path.extname(file.originalname).toLowerCase();
        if (allowedTypes[extension] !== file.mimetype) {
            callback(httpError(400, 'รูปโปรไฟล์ต้องเป็นไฟล์ JPG, PNG หรือ WEBP'));
            return;
        }
        callback(null, true);
    },
});
// ลบไฟล์รูปโปรไฟล์เดิมออกจากดิสก์ (relativePath รวมโฟลเดอร์แผนก เช่น "HR/user-a-3.png")
export function deleteAvatarFile(relativePath) {
    if (!relativePath)
        return;
    const fileName = path.basename(relativePath);
    // ลบทั้งตำแหน่งแบบใหม่ (โฟลเดอร์แผนก) และแบบเก่า (รากโฟลเดอร์) — กันไฟล์ขยะตกค้างจากรูปแบบเดิม
    const candidates = [path.join(avatarDirectory, relativePath), path.join(avatarDirectory, fileName)];
    for (const fullPath of candidates) {
        if (existsSync(fullPath)) {
            try {
                rmSync(fullPath);
            }
            catch {
                // ลบไฟล์ไม่สำเร็จไม่ถือเป็น error หลัก — path ใน DB ถูกลบแล้ว
            }
        }
    }
}
// URL สำหรับเรียกดูรูปผ่าน API — หา user id จากชื่อไฟล์ (รองรับชื่อไฟล์อิงชื่อผู้ใช้ เช่น สมชาย-3.png)
// แล้วคืน URL แบบ /avatars/user/<id> ให้ browser เรียกดูจาก path ในฐานข้อมูล ชื่อไทยจึงไม่กระทบการแสดงรูป
export function avatarUrlOf(relativePath) {
    if (!relativePath)
        return null;
    // อย่าส่ง URL ของรูปที่ไม่มีอยู่จริงกลับไปให้ browser เพราะจะทำให้ทุกหน้าขึ้น 404
    // (เช่น path ค้างจากการ import ฐานข้อมูลหรือไฟล์ถูกลบไปแล้ว) ให้ UI ใช้ตัวอักษรย่อแทน
    const storedPath = path.resolve(avatarDirectory, relativePath);
    if (!storedPath.startsWith(`${avatarDirectory}${path.sep}`) || !existsSync(storedPath))
        return null;
    const fileName = path.basename(relativePath);
    // รูปแบบทั้งเก่าและใหม่: ตัวเลขสุดท้ายของชื่อไฟล์ก่อนนามสกุล = user id (เช่น สมชาย-3.png, user-3.png, hr-user-a-3.png)
    const userId = fileName.match(/^(?:user-)?(?:.*-)?(\d+)\.\w+$/)?.[1];
    if (userId)
        return `/boswell-api/v1/avatars/user/${userId}`;
    const encoded = relativePath
        .split(path.sep)
        .map((segment) => encodeURIComponent(segment))
        .join('/');
    return `/boswell-api/v1/avatars/${encoded}`;
}
//# sourceMappingURL=avatar-upload.middleware.js.map