const {defineConfig}=require("vite");
module.exports=defineConfig({root:"frontend",build:{outDir:"../dist",emptyOutDir:true},server:{host:"127.0.0.1",port:5173}});
