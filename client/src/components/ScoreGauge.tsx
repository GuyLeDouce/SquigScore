export function ScoreGauge({score}:{score:number}){return <div className="gauge" style={{'--score':`${score/10}%`} as React.CSSProperties}><strong>{score}</strong><span>/ 1,000</span></div>}
