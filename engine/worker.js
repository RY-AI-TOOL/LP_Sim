// 株の利回りを変えた場合の計算を、画面とは別のところ（Web Worker）で行う。画面が固まらないようにするため
import { runMonteCarlo } from './simulate.js?v=202612261229';

self.onmessage = (e) => {
  const { id, inputs } = e.data;
  self.postMessage({ id, res: runMonteCarlo(inputs) });
};
