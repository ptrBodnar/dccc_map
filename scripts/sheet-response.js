// Google Visualization повертає JSON усередині виклику setResponse(...).
function readSheetRows(raw) {
  return JSON.parse(raw.substring(47).slice(0, -2)).table.rows;
}
