'use strict';

/**
 * Небольшая обёртка над Win32 через koffi.
 * Нужна только для двух вещей:
 *   1) определить, что игра сейчас на переднем плане;
 *   2) по одной ручной горячей клавише отправить в игру одно нажатие Ctrl+C
 *      и дождаться, пока Windows сообщит, что буфер обмена изменился.
 *
 * Оверлей не читает память игры, не внедряется в процесс и не следит за буфером
 * постоянно. GetClipboardSequenceNumber не читает содержимое буфера.
 */

let native = null;

function loadNative() {
  if (native !== null) return native;
  if (process.platform !== 'win32') {
    native = { available: false };
    return native;
  }

  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');

    const kernel32 = koffi.load('kernel32.dll');
    const GetForegroundWindow = user32.func('void* __stdcall GetForegroundWindow()');
    const GetWindowThreadProcessId = user32.func(
      'uint32_t __stdcall GetWindowThreadProcessId(void *hwnd, _Out_ uint32_t *pid)'
    );
    const OpenProcess = kernel32.func(
      'void* __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)'
    );
    const QueryFullProcessImageNameW = kernel32.func(
      'int __stdcall QueryFullProcessImageNameW(void *process, uint32_t flags, _Out_ uint16_t *buffer, _Inout_ uint32_t *size)'
    );
    const CloseHandle = kernel32.func('int __stdcall CloseHandle(void *handle)');
    const GetClipboardSequenceNumber = user32.func(
      'uint32_t __stdcall GetClipboardSequenceNumber()'
    );
    const MapVirtualKeyA = user32.func(
      'uint32_t __stdcall MapVirtualKeyA(uint32_t uCode, uint32_t uMapType)'
    );
    const keybd_event = user32.func(
      'void __stdcall keybd_event(uint8_t bVk, uint8_t bScan, uint32_t dwFlags, uintptr_t dwExtraInfo)'
    );
    const GetCursorPos = user32.func(
      'int __stdcall GetCursorPos(_Out_ int32_t *point)'
    );

    const VK_CONTROL = 0x11;
    const VK_C = 0x43;
    const KEYEVENTF_KEYUP = 0x0002;

    function foregroundExecutable() {
      try {
        const hwnd = GetForegroundWindow();
        if (!hwnd) return '';
        const pidHolder = [0];
        GetWindowThreadProcessId(hwnd, pidHolder);
        const pid = pidHolder[0];
        if (!pid) return '';
        // PROCESS_QUERY_LIMITED_INFORMATION
        const handle = OpenProcess(0x1000, 0, pid);
        if (!handle) return '';
        try {
          const buffer = new Uint16Array(1024);
          const sizeHolder = [1024];
          const ok = QueryFullProcessImageNameW(handle, 0, buffer, sizeHolder);
          if (!ok) return '';
          let result = '';
          const length = Math.min(sizeHolder[0], buffer.length);
          for (let i = 0; i < length; i++) {
            result += String.fromCharCode(buffer[i]);
          }
          return result;
        } finally {
          CloseHandle(handle);
        }
      } catch {
        return '';
      }
    }

    function scan(vk) {
      return MapVirtualKeyA(vk, 0) & 0xff;
    }

    function sleepSync(ms) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    }

    native = {
      available: true,
      getCursorPoint() {
        const p = [0, 0];
        try {
          if (GetCursorPos(p)) return { x: p[0], y: p[1] };
        } catch {
          /* ignore */
        }
        return null;
      },
      getForegroundExecutable() {
        return foregroundExecutable();
      },
      getForegroundTitle() {
        try {
          return foregroundExecutable();
        } catch {
          return '';
        }
      },
      isGameForeground() {
        const exe = foregroundExecutable().toLowerCase();
        const base = exe.split(/[\\/]/).pop();
        return (
          base === 'pathofexilesteam.exe' ||
          base === 'pathofexile.exe' ||
          base === 'pathofexile2.exe' ||
          base === 'pathofexile_x64steam.exe' ||
          base === 'pathofexile_x64.exe'
        );
      },
      getClipboardSequence() {
        try {
          return Number(GetClipboardSequenceNumber()) >>> 0;
        } catch {
          return 0;
        }
      },
      /**
       * Одно программное нажатие Ctrl+C. Вызывается строго один раз на одно
       * ручное нажатие горячей клавиши.
       */
      sendCopyShortcut() {
        const ctrlScan = scan(VK_CONTROL);
        const cScan = scan(VK_C);
        keybd_event(VK_CONTROL, ctrlScan, 0, 0);
        sleepSync(18);
        keybd_event(VK_C, cScan, 0, 0);
        sleepSync(28);
        keybd_event(VK_C, cScan, KEYEVENTF_KEYUP, 0);
        sleepSync(18);
        keybd_event(VK_CONTROL, ctrlScan, KEYEVENTF_KEYUP, 0);
      },
    };
  } catch (error) {
    native = { available: false, error: String(error && error.message ? error.message : error) };
  }
  return native;
}

function getNative() {
  return loadNative();
}

module.exports = { getNative };
