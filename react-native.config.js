module.exports = {
  dependency: {
    platforms: {
      ios: null,
      android: {
        sourceDir: './android',
        packageImportPath: 'import com.kukaprinter.escpos.KukaEscPosPackage;',
        packageInstance: 'new KukaEscPosPackage()',
      },
    },
  },
};
