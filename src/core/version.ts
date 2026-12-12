import { license, version } from '../../package.json';

/** The app's version, from package.json (npm run release changes it). Also written into .cbpm files. */
export const APP_VERSION: string = version;
export const APP_LICENSE: string = license;
