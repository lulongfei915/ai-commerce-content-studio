export const promptLimit = 6000;
export const referenceTag = (id: string) => `[[ref:${id}]]`;
export const referencePattern = /\[\[ref:([^\]\r\n]+)\]\]/g;
