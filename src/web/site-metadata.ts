export const siteMetadata = {
  title: "Curve · 日语学习",
  description: "从平假名开始学习日语。",
};

export const homeOpenGraph = {
  ...siteMetadata,
  images: [{
    url: "https://curve.ku10.com/curve-share.png",
    width: 512,
    height: 512,
    type: "image/png",
    alt: "Curve 日语学习标志",
  }],
};
