import type {Brief,Version} from './director.ts'

export const exampleBrief:Brief={
  line:'ISLAND_010',
  mode:'scene',
  scene:'Thomas 刚乘船抵达小岛，岸上飘着细雨。无线电接通，老搭档 Lauren 确认他已平安上岸，终于松了口气。她不想让他听出自己有多担心，便拿天气和他的特工身份开个玩笑。',
  source:'',
  notes:'成熟、低沉的美式口语。像在和老搭档说悄悄话，用停顿和一点笑意传达关心。三句以内。'
}

export const exampleVersions:Version[]=[
  {
    title:'特工先生',
    summary:'先确认他平安，再聊起天气，把两人熟悉的玩笑留到最后。',
    mood:'轻松调侃',
    lines:[
      {
        en:'Alright, Thomas. Looks like you’ve made it to the island.',
        zh:'好了，托马斯。看来你已经上岛了。',
        cue:'quietly, with dry confidence',
        note:'叫完名字松一口气，停半拍，再用平常汇报的口吻说后半句。'
      },
      {
        en:'Bit of a drizzle out there, huh?',
        zh:'那边飘着小雨，是吧？',
        cue:'slightly amused',
        note:'轻轻带过 drizzle，尾音微扬，像是等他回一句俏皮话。'
      },
      {
        en:'But a little rain’s no match for you, Mr. Secret Agent.',
        zh:'不过这点雨可难不倒你，特工先生。',
        cue:'softly teasing',
        note:'在 you 后停一下，把最后的称呼念得慢而郑重，藏着笑意。'
      }
    ]
  },
  {
    title:'旱地上的雨',
    summary:'一本正经地说错一个词，再挑自己的语病，逗老搭档一笑。',
    mood:'沉稳',
    lines:[
      {
        en:'Back on dry land, Thomas.',
        zh:'总算回到干爽的陆地上了，托马斯。',
        cue:'matter-of-fact',
        note:'略重读 dry，整句像例行确认，先别让人听出下面有包袱。'
      },
      {
        en:'Well, back on land.',
        zh:'嗯，回到陆地上了。',
        cue:'deadpan, correcting herself',
        note:'留一拍给雨声，若无其事地改口，重音落在 land 上。'
      },
      {
        en:'I hear you secret agents are waterproof.',
        zh:'听说你们特工都防水。',
        cue:'wry, with a faint smile',
        note:'前半句稍快，到 waterproof 再放慢，压低尾音收住笑。'
      }
    ]
  },
  {
    title:'差点说出口',
    summary:'让关心先漏出来一点，等他快要当真时，才拿雨作掩饰。',
    mood:'担忧',
    lines:[
      {
        en:'You made it ashore, Thomas.',
        zh:'你平安上岸了，托马斯。',
        cue:'softly relieved',
        note:'压低音量，念到名字时才放松，仿佛这句话只说给自己听。'
      },
      {
        en:'I was starting to worry...',
        zh:'我都有点担心了……',
        cue:'hesitant, trailing off',
        note:'在 worry 上放慢，让话音自然断掉，留出一秒钟的空白。'
      },
      {
        en:'About the rain, of course.',
        zh:'当然，担心的是这场雨。',
        cue:'recovering, gently amused',
        note:'迅速接上前一句，轻点 rain，最后两个词带一点自嘲。'
      }
    ]
  }
]
