function s(o,r=1){const t=parseFloat(o);if(Number.isNaN(t))return"";const a=t.toFixed(r),e=t.toFixed(2);return parseFloat(a)>=5&&parseFloat(e)<5?e:a}export{s as f};
