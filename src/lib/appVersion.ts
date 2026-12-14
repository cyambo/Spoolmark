/**
 * The version shown in the app and in bug reports. A build from the commit
 * tagged `v<version>` is that release, so it shows the plain version. Any
 * other build adds its commit as SemVer build metadata ("0.1.0+abc1234"), so
 * it can't be mistaken for the release.
 */
export function formatAppVersion(version: string, commit: string, isReleaseBuild: boolean): string {
  return isReleaseBuild ? version : `${version}+${commit}`
}
