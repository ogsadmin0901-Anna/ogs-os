// Lỗi tham số / nghiệp vụ của công cụ MCP — câu báo cho model (isError), không phải lỗi máy chủ. File riêng, không nhập gì: các file
// khai công cụ (tool-defs.ts, crm-model.ts) cùng dùng mà không nhập vòng lẫn nhau. tool-defs.ts export lại để code cũ giữ nguyên.

export class ToolInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolInputError";
  }
}
