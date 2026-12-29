import fs from 'node:fs'
for(const key of ['cmaps','standard_fonts','wasm','iccs'])fs.cpSync('node_modules/pdfjs-dist/'+key,'dist/pdf/'+key,{recursive:true})
console.log('PDF.js resources copied')
