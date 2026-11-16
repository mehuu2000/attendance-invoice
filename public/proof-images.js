const maxDimension = 1800;
const maxEncodedLength = 1_600_000;
export const maxBackupBytes = 15_000_000;

export function validateProofImage(image) {
  if (!image || typeof image.data !== "string" || image.data.length > maxEncodedLength ||
    image.data.length % 4 !== 0 || !image.data.startsWith("/9j/") || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data) ||
    ![image.width, image.height].every((value) => Number.isInteger(value) && value > 0 && value <= maxDimension)) {
    throw new Error("証明画像の形式が正しくありません。");
  }
  const name = typeof image.name === "string" ? image.name.slice(0, 200) : "";
  return { name, data: image.data, width: image.width, height: image.height };
}

export async function readProofImage(file, name = file.name) {
  if (file.size > 20_000_000) throw new Error("20MB以下の画像を選択してください。");
  if (file.type && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("PNG・JPEG・WebPの画像を選択してください。");
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("画像を読み込めませんでした。PNG・JPEG・WebPの画像を確認してください。");
  }
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    for (const quality of [0.88, 0.75, 0.6]) {
      const data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
      if (data.length <= maxEncodedLength) return validateProofImage({ name, data, width, height });
    }
    throw new Error("証明画像のサイズが大きすぎます。小さい画像を選択してください。");
  } finally {
    bitmap.close();
  }
}

export function proofImageBytes(image) {
  return Uint8Array.from(atob(image.data), (character) => character.charCodeAt(0));
}

export async function restoreProofImage(image) {
  return readProofImage(new Blob([proofImageBytes(image)], { type: "image/jpeg" }), image.name);
}
