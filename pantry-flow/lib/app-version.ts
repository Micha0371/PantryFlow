// The version line in Settings: "0.1.0 (2)" with an Android build number, "0.1.0" without,
// null (row omitted) when the config carries no version.
export function appVersionLabel(
  config: { version?: string; android?: { versionCode?: number } } | null | undefined,
): string | null {
  const version = config?.version;
  if (!version) return null;
  const code = config?.android?.versionCode;
  return code === undefined ? version : `${version} (${code})`;
}
