const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// Use one Firebase build per platform
// to avoid the dual-package hazard (ESM vs CJS having duplicate FirebaseApp instances).
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@firebase/app') {
    return {
      filePath: path.resolve(__dirname, 'node_modules/@firebase/app/dist/index.cjs.js'),
      type: 'sourceFile',
    };
  }
  if (moduleName === 'firebase/app') {
    return {
      filePath: path.resolve(__dirname, 'node_modules/firebase/app/dist/index.cjs.js'),
      type: 'sourceFile',
    };
  }
  if (moduleName === '@firebase/component') {
    return {
      filePath: path.resolve(__dirname, 'node_modules/@firebase/component/dist/index.cjs.js'),
      type: 'sourceFile',
    };
  }
  if (moduleName === '@firebase/auth' || moduleName === 'firebase/auth') {
    const authBuild = platform === 'web' ? 'browser-cjs' : 'rn';
    return {
      filePath: path.resolve(
        __dirname,
        'node_modules/firebase/node_modules/@firebase/auth/dist', authBuild, 'index.js'
      ),
      type: 'sourceFile',
    };
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
