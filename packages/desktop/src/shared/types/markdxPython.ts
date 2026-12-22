export interface PythonPlan {
  /** Everything the data packages need is already on disk. */
  installed: boolean
  /** What a download would fetch (empty when installed). */
  packages: Array<{ name: string; bytes: number | null }>
  /** Null when the host did not say how large the files are. */
  totalBytes: number | null
  host: string
}
