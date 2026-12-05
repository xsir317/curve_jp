const feedbackPhrases = new Map([
  ["本卡教读法", "这里读作"],
  ["本卡读", "这里读作"],
  ["这里读「", "这里读作「"],
  ["本卡指", "这里表示"],
  ["此处指", "这里表示"],
  ["本卡练习", "本课练习"],
  ["本卡练连接", "这个形式可连接"],
  ["本卡教", "这里用的是"],
  ["本卡用来", "可用于"],
  ["本卡也可认", "也可指"],
  ["本卡为", "是"],
  ["本卡以", "本课以"],
  ["本卡偏重", "这里侧重"],
  ["本卡常形容", "常形容"],
  ["本卡形容", "可形容"],
  ["先教「", "本课练习「"],
  ["先教", "本课用的是"],
  ["此义也写", "这个义项也写"],
  ["此义写", "这个义项写"],
]);
const editorialPhrases = new RegExp([...feedbackPhrases.keys()].join("|"), "gu");

export function learnerVocabularyFeedback(text: string) {
  return text.replace(editorialPhrases, (phrase) => feedbackPhrases.get(phrase) ?? phrase);
}
