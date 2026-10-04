/** Storage failures, and the text shown for them. The app keeps working without saving. */

export class StorageUnavailableError extends Error {
  constructor() {
    super('IndexedDB is not available')
    this.name = 'StorageUnavailableError'
  }
}

export class StorageBlockedError extends Error {
  constructor() {
    super('Database upgrade blocked by another open tab')
    this.name = 'StorageBlockedError'
  }
}

export class SessionNotFoundError extends Error {
  constructor(id: string) {
    super(`No saved session with id ${id}`)
    this.name = 'SessionNotFoundError'
  }
}

export interface StorageErrorInfo {
  title: string
  message: string
}

export function describeStorageError(err: unknown): StorageErrorInfo {
  const name = err instanceof Error || err instanceof DOMException ? err.name : ''
  switch (name) {
    case 'StorageUnavailableError':
    case 'InvalidStateError':
    case 'SecurityError':
      return {
        title: 'Saving is not available',
        message:
          'This browser does not allow ClearAid to store data, which can happen in private browsing. You can still record and review sessions, but they are not kept.',
      }
    case 'QuotaExceededError':
      return {
        title: 'Storage is full',
        message: 'The browser has no space left for ClearAid. Delete old sessions or free up space on this device, then try again.',
      }
    case 'StorageBlockedError':
      return {
        title: 'Another ClearAid tab is open',
        message: 'Close other tabs with ClearAid open, then reload this page.',
      }
    case 'SessionNotFoundError':
      return {
        title: 'Session not found',
        message: 'This session is not saved on this device. It may have been deleted.',
      }
    default:
      return {
        title: 'Could not access saved sessions',
        message: 'Something went wrong while reading or writing saved sessions. Reload the page and try again.',
      }
  }
}
