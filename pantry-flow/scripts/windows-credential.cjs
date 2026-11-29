'use strict';
// Reads a generic Windows Credential Manager entry inside a PowerShell child process and returns its
// value to the caller only (never printed, logged or written to a file). Used for the upload-key
// password (KAN-77) and the Sentry upload token (KAN-104).
const path = require('node:path');

function readWindowsCredential(target) {
  if (!/^[A-Za-z0-9_\/.-]+$/.test(target)) throw new Error('Invalid credential name');
  const { spawnSync } = require('node:child_process');
  const script = `$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PfCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL { public int Flags; public int Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten; public int CredentialBlobSize; public IntPtr CredentialBlob;
    public int Persist; public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName; }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredRead(string target, int type, int flags, out IntPtr cred);
  [DllImport("advapi32.dll")] public static extern void CredFree(IntPtr cred);
  public static string Read(string target) {
    IntPtr p; if (!CredRead(target, 1, 0, out p)) return null;
    try { var c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
      var bytes = new byte[c.CredentialBlobSize]; Marshal.Copy(c.CredentialBlob, bytes, 0, bytes.Length);
      // cmdkey stores UTF-16; other tools store UTF-8. A password or token has no NUL byte.
      bool utf16 = Array.IndexOf(bytes, (byte)0) >= 0;
      return (utf16 ? System.Text.Encoding.Unicode : System.Text.Encoding.UTF8).GetString(bytes); } finally { CredFree(p); }
  }
}
'@
$value = [PfCred]::Read('${target}')
if (-not $value) { exit 3 }
[Console]::Out.Write($value)`;
  const powershell = path.join(process.env.SystemRoot || String.raw`C:\Windows`, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  if (result.status !== 0 || !result.stdout) throw new Error(`Credential ${target} could not be read (exit ${result.status})`);
  return result.stdout;
}

module.exports = { readWindowsCredential };
