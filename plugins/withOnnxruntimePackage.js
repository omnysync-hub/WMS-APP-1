/**
 * Register OnnxruntimePackage in MainApplication.
 *
 * onnxruntime-react-native's own config plugin only adds the Gradle
 * dependency; the package has no react-native.config.js and only a
 * legacy unimodule.json, so Expo autolinking never registers it.
 * Result on build 15 (v1.0.13): the native classes and .so files were
 * compiled into the APK but NativeModules.Onnxruntime was undefined,
 * so face enrollment/check-in could never run. This plugin adds the
 * manual registration the MainApplication template reserves for
 * packages that cannot be autolinked.
 */
const { withMainApplication } = require("@expo/config-plugins");

const IMPORT_LINE = "import ai.onnxruntime.reactnative.OnnxruntimePackage";
const ADD_LINE = "add(OnnxruntimePackage())";

function withOnnxruntimePackage(config) {
  return withMainApplication(config, (config) => {
    if (config.modResults.language !== "kt") {
      throw new Error(
        "withOnnxruntimePackage: expected Kotlin MainApplication, got " +
          config.modResults.language
      );
    }
    let contents = config.modResults.contents;

    if (!contents.includes(IMPORT_LINE)) {
      contents = contents.replace(
        "import com.facebook.react.PackageList",
        `${IMPORT_LINE}\nimport com.facebook.react.PackageList`
      );
    }

    if (!contents.includes(ADD_LINE)) {
      const anchor =
        "// Packages that cannot be autolinked yet can be added manually here, for example:";
      if (!contents.includes(anchor)) {
        throw new Error(
          "withOnnxruntimePackage: manual-packages anchor not found in MainApplication"
        );
      }
      contents = contents.replace(anchor, `${anchor}\n          ${ADD_LINE}`);
    }

    config.modResults.contents = contents;
    return config;
  });
}

module.exports = withOnnxruntimePackage;
