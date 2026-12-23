import React from 'react'
export function Portrait({icon}:{icon:number}){
 const [light,mid,bg,ink]=[['#ffe0b4','#c68059','#d49061','#372a2b'],['#dbedda','#879d89','#799487','#242f32'],['#c7e6ff','#7b98b8','#68819e','#252c3a'],['#f3d8f3','#ac85ad','#9974a0','#302837']][icon%4]
 return <svg className="portrait" viewBox="0 0 80 80" aria-hidden="true" fill={ink}>
 <rect width="80" height="80" fill={bg}/>
 <circle cx="37" cy="32" r="31" fill={light} opacity=".38"/>
 <path d="M0 66L80 28V80H0" opacity=".13"/>
 {icon===0?<g>
   <path d="M8 80q2-12 20-17l6-12-8-22 10-16 12-3 9 9 1 13 5 9-5 2-2 12q-2 3-12 2l2 8 12 15" fill={light}/>
   <path d="M40 56l12 2-9 2 2 5-9 6zM47 33l9 1-4 7-4-1zM58 42l-6 1 3-3z" fill={mid}/>
   <path d="M2 80l6-11 17-10 6-7 8 8 5 14 3-10 12 2 14 14zM54 19c0 14-17 12-16 23-8-7-10 6-2 8-5 5-10 10-20 8l-8-5 6-3c-6-12 4-22 6-30C25 1 47 0 56 11c9 11 1 16 1 16z"/>
   <path d="M47 33q4-4 10-1l-2 1zM49 36l7-1-4 3zM52 47l6-1-2 3z"/>
   <path d="M53 12c-18-11-32 6-29 29M31 43q0 11 20 9" fill="none" stroke={ink} strokeWidth="5"/>
   <path d="M49 9q-28-6-25 29" fill="none" stroke={light} strokeWidth="1.8"/>
   <rect x="20" y="32" width="13" height="19" rx="6" stroke={mid} strokeWidth="2"/>
   <path d="M26 37v9m5 12 7 14-14-7m25-13h5" stroke={mid} strokeWidth="2" fill="none"/>
 </g>:icon===1?<g>
   <path d="M14 37l4 14 6 3-2 10L0 76V81H80V76L52 62l1-5 5-1 1-6-1-4 5-2-5-9 2-9z" fill={light}/>
   <path d="M28 33l31-6-1 11-9 5 4 7-7 13-22-2z" fill={mid}/>
   <path d="M3 80L0 70l16-5-3-9 14-4 16 10 12-2 1 5 14 4 10 9v2zM13 44C3 7 33 0 51 11l8 8 2 7 10 5-36 4-4 12-8 5z"/>
   <path d="M16 28Q18 6 40 10L53 21l-9 4-6-5-6 8zM44 10l13 11-2-12zM11 31l48-6-3 3z" fill={bg}/>
   <path d="M47 36l11-2-2 4-7 2zM52 48l7-1-4 3zM35 36l10 20 10 1-2 5-13-4-9-18z"/>
   <rect x="19" y="31" width="14" height="19" rx="5" stroke={mid} strokeWidth="2"/>
   <path d="M25 35v9m-9 19 18 8 19-4m-6-50-7-8" fill="none" stroke={light} opacity=".6" strokeWidth="2"/>
 </g>:icon===2?<g>
   <path d="M4 80l5-14 21-7 1-12-5-11 2-14 26-7 3 16 5 11-5 1-2 12-9 1 1 7 16 17z" fill={light}/>
   <path d="M27 32l30-6-1 11-9 2 1 7 7 9-12-2 3 9-14-8z" fill={mid}/>
   <path d="M0 80l6-12 18-10 4-7 13 13 6-5 4 4 16 7 8 10zM17 24L7 17C16 9 41 3 49 7l16 10-6 5 11 6-26 3-8-1-4 13-6 3-8-7zM47 35l10-1-2 4zM51 46l6 1-4 1z"/>
   <path d="M18 22l41-6v5l-39 5zM42 12l8-1-2 6-3 1zM29 57l10 9-2 5zM47 60l-4 10-2-4z" fill={light}/>
   <path d="M65 80V56m-6-3q7 9 13 0V46" stroke={ink} strokeWidth="4" fill="none"/>
   <rect x="62" y="38" width="7" height="17" rx="4"/>
 </g>:<g><path d="M7 80q2-14 20-18l3-18-6-18 14-11 18 4 1 12 6 10-5 2-3 12-10 1 4 7 18 17z" fill={light}/><path d="M2 80l6-11 14-8-3-9 15-4 9 20 5-9 16 7 13 14zM20 46l4-14-22-1L20 22l4-13 29 2 7 12 15 4-18 4-19 3-8 14zM45 35l12-1-4 4zM51 48l7-1-3 2z"/><path d="M21 20l37 1 2 4-40-1z" fill={mid}/></g>}
 </svg>
}

