interface SerialPortFilter {
  usbVendorId?: number
  usbProductId?: number
  bluetoothServiceClassId?: number | string
}

interface SerialPortInfo {
  usbVendorId?: number
  usbProductId?: number
  serialNumber?: string
  bluetoothServiceClassId?: number | string
}

interface SerialOptions {
  baudRate: number
  dataBits?: 7 | 8
  stopBits?: 1 | 2
  parity?: 'none' | 'even' | 'odd'
  bufferSize?: number
  flowControl?: 'none' | 'hardware'
}

interface SerialOutputSignals {
  dataTerminalReady?: boolean
  requestToSend?: boolean
  break?: boolean
}

interface SerialPort extends EventTarget {
  readonly readable: ReadableStream<Uint8Array> | null
  readonly writable: WritableStream<Uint8Array> | null
  open(options: SerialOptions): Promise<void>
  close(): Promise<void>
  getInfo(): SerialPortInfo
  setSignals?(signals: SerialOutputSignals): Promise<void>
  forget?(): Promise<void>
}

interface Serial extends EventTarget {
  requestPort(options?: {
    filters?: SerialPortFilter[]
    allowedBluetoothServiceClassIds?: Array<number | string>
  }): Promise<SerialPort>
  getPorts(): Promise<SerialPort[]>
}

interface Navigator {
  readonly serial?: Serial
}
