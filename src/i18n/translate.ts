// Kiểu hàm dịch truyền vào hàm / hằng ngoài component (OGS-73): component lấy bằng useTranslations("<namespace>") /
// await getTranslations("<namespace>") rồi truyền vào, vd `statusLabel(t, status)`. Khoá tương đối theo namespace của file khai báo.

export type TranslateValues = Record<string, string | number | Date>;
export type Translate = (key: string, values?: TranslateValues) => string;
