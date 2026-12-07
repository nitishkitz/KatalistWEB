/** Reversed, same-month day ranges are ambiguous; never silently sort them. */
export function reversedDateRange(text:string):{phrase:string;start:number;end:number;month:string}|null {
 const m=text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:[-–—]|to)\s*(\d{1,2})(?:st|nd|rd|th)?\s*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i);
 if(!m)return null;const start=Number(m[1]),end=Number(m[2]);return start<=31&&end>=1&&start>end?{phrase:m[0],start,end,month:m[3]!}:null;
}
