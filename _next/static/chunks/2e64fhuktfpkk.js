(()=>{"use strict";(globalThis.TURBOPACK||(globalThis.TURBOPACK=[])).push(["object"==typeof document?document.currentScript:void 0,20431,a=>{var b=a.i(43476),c=a.i(34166);a.s(["f",0,function({fen:a,orientation:d,className:e=""}){let f=a.split(" ")[0].split("/").map(a=>[...a.replace(/\d/g,a=>".".repeat(Number(a)))]),g=a=>`${("w"===d?a:7-a)*100/7}%`,h=[...f.flatMap((a,b)=>a.flatMap((a,d)=>{if("."===a)return[];let e=a.toUpperCase();return{image:(0,c.i)((a===e?"w":"b")+e),position:`${g(d)} ${g(b)}`,size:"12.5% 12.5%"}})),{image:c.t,position:"0 0",size:"100% 100%"}];return(0,b.jsx)("div",{"aria-hidden":"true",className:`aspect-square rounded bg-board-dark bg-no-repeat ${e}`,style:{backgroundImage:h.map(({image:a})=>a).join(", "),backgroundPosition:h.map(({position:a})=>a).join(", "),backgroundSize:h.map(({size:a})=>a).join(", ")}})}])},32538,a=>{var b=a.i(43476),c=a.i(75627),d=a.i(22016);function e(a,b,c){return{id:a,name:b,moves:c.split("|").map(a=>{let[b,...c]=a.trim().split(": ");return c.length?{san:b,note:c.join(": ")}:{san:b}})}}let f=[{id:"italian",name:"Итальянская партия",side:"w",short:"Быстрое развитие и давление на f7",ideas:["Слон на c4 смотрит на пешку f7. Её защищает только король, поэтому это самое слабое место чёрных в начале партии.","Сначала выводим фигуры и прячем короля, а потом готовим продвижение пешки на d4."],lines:[e("main","Спокойный вариант",`e4: Пешка занимает центр и открывает дорогу слону и ферзю. | e5
        | Nf3: Конь выходит в игру и сразу нападает на пешку e5. | Nc6
        | Bc4: Слон встаёт на активное поле и смотрит на f7. | Bc5
        | c3: Готовим ход пешкой на d4. | Nf6
        | d3: Защищаем пешку e4 и открываем второго слона. | d6
        | O-O: Король в безопасности, ладья ближе к центру. | O-O
        | Re1: Ладья поддерживает центр. | a6
        | Bb3: Слон заранее уходит от нападения пешкой и остаётся на важной диагонали.`),e("two-knights","Чёрные сразу выводят второго коня",`e4: Начинаем с центра. | e5
        | Nf3: Нападаем на пешку e5. | Nc6
        | Bc4: Слон смотрит на f7. | Nf6
        | d3: Чёрные напали на пешку e4, поэтому спокойно её защищаем. | Be7
        | O-O: Прячем короля. | O-O
        | Re1: Укрепляем пешку e4. | d6
        | c3: Готовим ход пешкой на d4. Слон при нападении сможет отойти через b3 на c2.`)]},{id:"london",name:"Лондонская система",side:"w",short:"Одна надёжная расстановка почти против всего",ideas:["Слон выходит на f4 до того, как пешка встанет на e3. Иначе он останется заперт за своими пешками.","Пешки на d4, e3 и c3 образуют крепкий треугольник. Схему легко запомнить, и она подходит против большинства ответов."],lines:[e("main","Против пешки на d5",`d4: Занимаем центр. | d5
        | Bf4: Слон выходит раньше, чем пешка закроет ему дорогу. | Nf6
        | e3: Поддерживаем центр и открываем второго слона. | c5
        | c3: Треугольник готов: центр надёжно защищён. | Nc6
        | Nd2: Поле c3 занято пешкой, поэтому конь выходит на d2. | e6
        | Ngf3: Второй конь берёт под контроль поле e5. | Bd6
        | Bg3: Отступаем. Если слона побьют, возьмём пешкой h и откроем дорогу ладье. | O-O
        | Bd3: Слон смотрит на пешку h7 рядом с королём. Теперь можно рокировать.`),e("fianchetto","Против слона на g7",`d4: Занимаем центр. | Nf6
        | Bf4: Играем ту же схему. | g6
        | e3: Укрепляем пешку d4. | Bg7
        | Nf3: Развиваем коня. | O-O
        | Be2: Слон освобождает место для рокировки. | d6
        | h3: Даём слону f4 поле h2 на случай нападения конём. | Nbd7
        | O-O: Король в безопасности, позиция крепкая.`)]},{id:"queens-gambit",name:"Ферзевый гамбит",side:"w",short:"Предлагаем пешку ради сильного центра",ideas:["Ход пешкой на c4 нападает на d5. Если чёрные возьмут пешку, удержать её они обычно не смогут.","Цель не выиграть пешку, а получить больше места в центре."],lines:[e("declined","Чёрные защищают d5 пешкой e6",`d4: Занимаем центр. | d5
        | c4: Предлагаем пешку и нападаем на центр. | e6
        | Nc3: Усиливаем давление на d5. | Nf6
        | Bg5: Связываем коня: за ним стоит ферзь. | Be7
        | e3: Открываем дорогу второму слону. | O-O
        | Nf3: Развиваем второго коня. | h6
        | Bh4: Слон отступает, но продолжает давить на коня f6.`),e("accepted","Чёрные берут пешку",`d4: Занимаем центр. | d5
        | c4: Предлагаем пешку. | dxc4
        | e3: Теперь слон сам нападает на пешку c4. | Nf6
        | Bxc4: Забираем пешку обратно, и слон стоит отлично. | e6
        | Nf3: Развиваем коня. | c5
        | O-O: Король спрятан, а фигуры готовы к игре в центре.`),e("slav","Чёрные защищают d5 пешкой c6",`d4: Занимаем центр. | d5
        | c4: Нападаем на d5. | c6
        | Nf3: Спокойно развиваемся. | Nf6
        | Nc3: Усиливаем давление на центр. | dxc4
        | a4: Не даём защитить пешку ходом b5. | Bf5
        | e3: Нападаем слоном на пешку c4. | e6
        | Bxc4: Забираем пешку обратно. Теперь можно рокировать.`)]},{id:"caro-kann",name:"Защита Каро-Канн",side:"b",short:"Крепкая защита против хода e4",ideas:["Пешка на c6 готовит d5. Чёрные борются за центр и при этом не ослабляют короля.","Главное преимущество: слон с c8 успевает выйти на f5 или g4 до того, как закроется пешками."],lines:[e("advance","Белые двигают пешку на e5",`e4 | c6: Готовим ход пешкой на d5.
        | d4 | d5: Нападаем на пешку e4.
        | e5 | Bf5: Слон выходит, пока дорога открыта.
        | Nf3 | e6: Строим крепкую цепочку пешек.
        | Be2 | Nd7: Развиваемся и готовим c5.
        | O-O | Ne7: На f6 коня побила бы пешка e5, поэтому он выходит через e7 и пойдёт на g6.`),e("classical","Белые защищают центр конём",`e4 | c6: Готовим ход пешкой на d5.
        | d4 | d5: Нападаем на пешку e4.
        | Nc3 | dxe4: Размениваем центральную пешку.
        | Nxe4 | Bf5: Развиваем слона с нападением на коня.
        | Ng3 | Bg6: Слон отступает и остаётся активным.
        | h4 | h6: Готовим слону поле h7, иначе пешка пойдёт на h5 и поймает его.
        | Nf3 | Nd7: Развиваемся и не пускаем коня на e5.`),e("exchange","Белые меняются на d5",`e4 | c6: Готовим ход пешкой на d5.
        | d4 | d5: Нападаем на пешку e4.
        | exd5 | cxd5: Забираем пешку обратно.
        | Bd3 | Nc6: Конь нападает на пешку d4.
        | c3 | Nf6: Развиваем второго коня.
        | Bf4 | Bg4: Слон выходит активно и нападает на ферзя.`)]},{id:"open-game",name:"Чёрными против e4: ответ e5",side:"b",short:"Как спокойно встретить самые частые атаки",ideas:["Чёрные сразу занимают центр и развивают фигуры так же быстро, как белые.","Главное не паниковать при ранних нападениях: почти на каждое есть простой ответ с развитием."],lines:[e("early-queen","Белые рано выводят ферзя",`e4 | e5: Занимаем центр.
        | Qh5 | Nc6: Защищаем пешку e5 и развиваем коня.
        | Bc4 | g6: Закрываем мат на f7 и прогоняем ферзя.
        | Qf3 | Nf6: Снова закрываем f7 и развиваемся.
        | Ne2 | Bg7: Ферзь белых ходил дважды, а у нас уже развиты три фигуры.`),e("fried-liver","Белые нападают конём на f7",`e4 | e5: Занимаем центр.
        | Nf3 | Nc6: Защищаем пешку e5.
        | Bc4 | Nf6: Развиваем коня и нападаем на e4.
        | Ng5 | d5: Закрываем слону дорогу к f7. Это главный ход!
        | exd5 | Na5: Не берём на d5 конём, а нападаем на слона.
        | Bb5+ | c6: Закрываемся от шаха и нападаем на слона.
        | dxc6 | bxc6: Пешкой меньше, зато нападаем на слона и быстро выводим фигуры.`),e("italian","Итальянская партия",`e4 | e5: Занимаем центр.
        | Nf3 | Nc6: Защищаем пешку e5.
        | Bc4 | Bc5: Слон встаёт так же активно.
        | c3 | Nf6: Нападаем на пешку e4.
        | d3 | d6: Укрепляем e5 и открываем второго слона.
        | O-O | O-O: Король в безопасности, позиция равная.`),e("spanish","Испанская партия",`e4 | e5: Занимаем центр.
        | Nf3 | Nc6: Защищаем пешку e5.
        | Bb5 | a6: Спрашиваем слона, куда он пойдёт.
        | Ba4 | Nf6: Развиваемся и нападаем на e4.
        | O-O | Be7: Готовим рокировку.
        | Re1 | b5: Белые грозят взять на c6, а потом забрать пешку e5, поэтому прогоняем слона.
        | Bb3 | d6: Надёжно защищаем e5 и открываем слона c8.`)]}];var g=a.i(20431),h=a.i(69628);function i({title:a,courses:e,after:f=0}){return(0,b.jsxs)("section",{className:"mb-8",style:{"--after":f,"--i":f},children:[(0,b.jsx)("h2",{className:"mb-2 animate-appear text-xl font-bold",children:a}),(0,b.jsx)("ul",{className:"cascade grid gap-x-8 gap-y-1 wide:grid-cols-2",children:e.map(a=>(0,b.jsx)("li",{children:(0,b.jsxs)(d.default,{href:`/openings/${a.id}`,className:"-mx-2 flex items-center gap-4 rounded-lg p-2 hover:bg-raised",children:[(0,b.jsx)(g.f,{fen:function(a){let b=new c.$;for(let c of a.lines[0].moves.slice(0,"w"===a.side?5:6))b.move(c.san);return b.fen()}(a),orientation:a.side,className:"w-28 shrink-0"}),(0,b.jsxs)("span",{children:[(0,b.jsx)("span",{className:"block text-lg font-bold",children:a.name}),(0,b.jsx)("span",{className:"block text-muted",children:a.short})]})]})},a.id))})]})}a.s(["OpeningsScreen",0,function(){return(0,b.jsxs)(h.P,{title:"Дебюты",children:[(0,b.jsx)(i,{title:"Играем белыми",courses:f.filter(a=>"w"===a.side)}),(0,b.jsx)(i,{title:"Играем чёрными",courses:f.filter(a=>"b"===a.side),after:3})]})}],32538)},69628,57675,a=>{var b=a.i(43476),c=a.i(22016);let d={undo:"M9 7 4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2",hint:"M9 18h6M10 21h4M8 14a6 6 0 1 1 8 0c-1 1-1 2-1 4H9c0-2 0-3-1-4z",flag:"M6 21V4h11l-2 4 2 4H6",send:"M4 12 20 4l-5 16-3-7z",close:"M6 6l12 12M18 6 6 18",sound:"M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11",mute:"M4 10v4h4l5 4V6L8 10zM17 10l4 4M21 10l-4 4",chat:"M4 5h16v11H11l-5 4v-4H4z",back:"M15 5l-7 7 7 7",next:"M9 5l7 7-7 7",arrow:"M20 12H5M11 5l-7 7 7 7",analyse:"M10.500 3.500a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM15.700 15.700 21 21M10.500 3.500v14M3.500 10.500h14",gear:"M12 8.700a3.300 3.300 0 1 1 0 6.600 3.300 3.300 0 0 1 0-6.600zM10.300 2.800h3.400l.5 2.600 1.900 1.100 2.500-.9 1.700 3-2 1.700v2.400l2 1.700-1.700 3-2.500-.9-1.900 1.100-.5 2.600h-3.400l-.5-2.600-1.900-1.100-2.500.9-1.700-3 2-1.700v-2.400l-2-1.700 1.700-3 2.500.9 1.900-1.100z",star:"M12 3.500l2.700 5.500 6 .9-4.300 4.200 1 6-5.400-2.800-5.400 2.800 1-6L3.300 9.900l6-.9z",show:"M7 4.500v15l12.500-7.500z",retry:"M19.500 12a7.500 7.500 0 1 1-2.300-5.400M19.800 3.500v4.300h-4.300",check:"M4.500 12.500l5 5 10-11",down:"M5 9l7 7 7-7"};function e({name:a,...c}){return(0,b.jsx)("svg",{viewBox:"0 0 24 24",width:"1.35em",height:"1.35em",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinejoin:"round",strokeLinecap:"round","aria-hidden":"true",...c,children:(0,b.jsx)("path",{d:d[a]})})}a.s(["f",0,e],57675);var f=a.i(16504);let g="grid shrink-0 max-wide:-mx-1 max-wide:size-11 wide:h-9 place-items-center rounded-lg text-muted hover:text-ink wide:-ml-1 wide:flex wide:w-full wide:items-center wide:gap-1";a.s(["K",0,function({text:a,onRetry:c}){return(0,b.jsxs)("div",{role:"alert",className:"max-w-xl animate-appear rounded-lg bg-alarm/20 p-4",children:[(0,b.jsx)("p",{children:a}),c&&(0,b.jsx)("button",{type:"button",className:"btn mt-3",onClick:c,children:"Попробовать снова"})]})},"P",0,function({title:a,back:d,children:h,aside:i,fit:j=!1}){let k=d&&(0,b.jsxs)(b.Fragment,{children:[(0,b.jsx)(e,{name:"back"})," ",(0,b.jsx)("span",{className:"hidden wide:inline",children:d.label})]});return(0,b.jsxs)("div",{className:"mx-auto max-w-6xl wide:px-8 wide:py-7",children:[(0,b.jsxs)("header",{className:"sticky top-[var(--safe-top)] z-20 flex h-[var(--topbar)] items-center gap-1 bg-ground/80 px-2 backdrop-blur-md wide:static wide:mb-5 wide:h-auto wide:flex-wrap wide:items-baseline wide:gap-x-4 wide:bg-transparent wide:px-0 wide:backdrop-blur-none",children:[(0,b.jsx)(f.MenuButton,{}),d&&("href"in d?(0,b.jsx)(c.default,{href:d.href,"aria-label":d.label,className:g,children:k}):(0,b.jsx)("button",{type:"button",onClick:d.onClick,"aria-label":d.label,className:g,children:k})),(0,b.jsx)("h1",{className:"min-w-0 animate-appear truncate [--from-x:-1.25rem] [--from-y:0] text-lg font-bold wide:text-4xl wide:font-extrabold",children:a}),i&&(0,b.jsx)("div",{className:"min-w-0 flex-1 animate-appear truncate [--from-y:0] px-2 text-right text-sm wide:ml-auto wide:flex-none wide:px-0 wide:text-base",children:i})]}),(0,b.jsx)("div",{className:`${j?"animate-appear filter-none! [--from-y:0]":"p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] wide:p-0"}`,children:h})]})},"o",0,function({children:a}){return(0,b.jsxs)("div",{className:"flex h-[var(--topbar)] shrink-0 items-center gap-1 px-2 wide:hidden",children:[(0,b.jsx)(f.MenuButton,{}),a]})},"x",0,()=>(0,b.jsx)("p",{className:"animate-appear text-muted",role:"status",style:{"--i":10},children:"Загружаю…"})],69628)}]);})()