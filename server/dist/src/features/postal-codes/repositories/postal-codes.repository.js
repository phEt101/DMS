import { db } from '../../../config/database.js';
export async function getProvinces() {
    const [rows] = await db.query(`SELECT DISTINCT province_name AS province
     FROM postal_codes
     WHERE province_name IS NOT NULL AND province_name != ''
     ORDER BY province_name ASC`);
    return rows;
}
export async function getDistricts(province) {
    const [rows] = await db.query(`SELECT DISTINCT city_name AS district
     FROM postal_codes
     WHERE province_name = ? AND city_name IS NOT NULL AND city_name != ''
     ORDER BY city_name ASC`, [province]);
    return rows;
}
export async function getSubdistricts(province, district) {
    const [rows] = await db.query(`SELECT DISTINCT district_name AS subdistrict
     FROM postal_codes
     WHERE province_name = ? AND city_name = ? AND district_name IS NOT NULL AND district_name != ''
     ORDER BY district_name ASC`, [province, district]);
    return rows;
}
export async function getPostalCode(province, district, subdistrict) {
    const [rows] = await db.query(`SELECT postal_code AS postalCode
     FROM postal_codes
     WHERE province_name = ? AND city_name = ? AND district_name = ?
     LIMIT 1`, [province, district, subdistrict]);
    return rows[0] ?? null;
}
//# sourceMappingURL=postal-codes.repository.js.map