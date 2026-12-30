/** The parts of Chrome's file access that TypeScript doesn't know about. */
interface FileSystemHandle {
  queryPermission(options: { mode: 'read' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'read' }): Promise<PermissionState>;
}
interface Window {
  showDirectoryPicker?(options?: { id?: string; mode?: 'read'; startIn?: string }): Promise<FileSystemDirectoryHandle>;
  showOpenFilePicker?(options?: { id?: string; multiple?: boolean; startIn?: string }): Promise<FileSystemFileHandle[]>;
}
interface DataTransferItem {
  getAsFileSystemHandle?(): Promise<FileSystemHandle | null>;
}
