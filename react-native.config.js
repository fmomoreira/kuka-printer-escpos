module.exports = {
  dependency: {
    platforms: {
      android: {
        sourceDir: './android',
        packageImportPath: 'import com.kukaprinter.escpos.KukaEscPosPackage;',
        packageInstance: 'new KukaEscPosPackage()',
      },
    },
  },
};
