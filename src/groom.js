export const styles = [
  {name:'Natural', palette:[0x241912,0x39271d,0x574034,0x958579,0x181411], attempts:112000, zoom:1},
  {name:'Copper sweep', palette:[0x4c2417,0x7b4228,0xb47848,0x683821,0x8c502a], attempts:55000, zoom:.89},
  {name:'Black curls', palette:[0x100d0e,0x302822,0x201718,0x352a24,0x251a18], attempts:35000, zoom:.87},
  {name:'Pink mohawk', palette:[0xe91768,0xff5a99,0xb40a44,0xff99c3,0xff3666], attempts:95000, zoom:.84},
  {name:'Shaved', palette:[], attempts:0, zoom:1},
  {name:'Taper fade', palette:[0x1d1411,0x392822,0x514033,0x827067,0x271c19], attempts:116000, zoom:.97},
  {name:'Side part', palette:[0x211a15,0x362820,0x68523c,0x514134,0x2c2119], attempts:93000, zoom:.90},
  {name:'Loose waves', palette:[0x2d1a16,0x53362a,0x785440,0x4a3029,0x3f2820], attempts:62000, zoom:.87},
  {name:'Silver brush-back', palette:[0x4a4340,0x7f756c,0xbdb1a3,0xa49a91,0x675b55], attempts:82500, zoom:.90},
  {name:'Crew cut', palette:[0x2a2119,0x46382e,0x715a49,0x544236,0x392a1d], attempts:105000, zoom:.96},
];

export const styleZoom = (index) => styles[index]?.zoom ?? 1;
export const isShortStyle = (index) => index===0 || index===5 || index===9;
