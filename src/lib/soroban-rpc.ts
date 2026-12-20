import { STELLAR_RPC_URL } from '../constants/config';

// Rejects on any transport-level failure. A JSON-RPC error carried in a 200 body
// still resolves, so callers can tell "the query was too expensive" from "the
// query never landed" and never mistake a dropped request for an empty result.
// Uses XHR to avoid the Axios Android TLS failure on Soroban JSON-RPC.
export function sorobanRpc(method: string, params: object): Promise<any> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', STELLAR_RPC_URL, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = 15000;
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(`Soroban RPC ${method}: HTTP ${xhr.status}`));
        return;
      }
      try {
        resolve(JSON.parse(xhr.responseText));
      } catch {
        reject(new Error(`Soroban RPC ${method}: unparseable response`));
      }
    };
    xhr.onerror = () => reject(new Error(`Soroban RPC ${method}: request failed`));
    xhr.ontimeout = () => reject(new Error(`Soroban RPC ${method}: request timed out`));
    xhr.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }));
  });
}

/**
 * XDR as base64. `toXDR('base64')` gives the wrong text on the phone, where the
 * bytes are a plain Uint8Array rather than a Buffer.
 */
export function xdrBase64(value: { toXDR(): Uint8Array }): string {
  const bytes = new Uint8Array(value.toXDR());
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
