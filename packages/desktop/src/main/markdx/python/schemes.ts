// Imported for its side effect by ./bootstrap: a custom scheme has to be
// declared before the app is ready, and nothing else is early enough.
import { protocol } from 'electron'

export const PYODIDE_SCHEME = 'markdx-pyodide'

protocol.registerSchemesAsPrivileged([
  // `corsEnabled` and `supportFetchAPI`: a worker loads the runtime as a module
  // and fetches its .wasm. Nothing else gets privileges.
  { scheme: PYODIDE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
])
