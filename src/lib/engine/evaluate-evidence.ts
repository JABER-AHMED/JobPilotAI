import { applicationProfileSchema } from "../schemas";
import { analyzeMatch } from "./analysis";

// Exercise the model-output checks deterministically without any network requests.
export async function evaluateEvidence() {
  const profile = applicationProfileSchema.parse({ skills:"React" });
  const finding = {quote:"React", priority:"required",status:"supported",fact:0,note:"Listed in profile"};
  const examples = [
    {label:"Accept a cited skill",value:finding,expected:"ai"},
    {label:"Reject an invented quote",value:{...finding,quote:"Rust"},expected:"fallback"},
    {label:"Reject an unknown CV reference",value:{...finding,fact:45},expected:"fallback"},
    {label:"Reject a claim without evidence",value:{...finding,fact:null},expected:"fallback"},
    {label:"Keep a missing mandatory skill visible",value:{...finding,quote:"Java"},expected:"ai"},
  ];
  return Promise.all(examples.map(async ({label,value,expected}) => {
    const result = await analyzeMatch("Required: React and Java.",profile,undefined,{
      name:"fixture",
      async generate(req) {
        const findings = value.quote === "Java" ? [finding,value] : [value];
        return {text:JSON.stringify({findings}),provider:"fixture",model:"fixture",
          promptName:req.promptName,promptVersion:req.promptVersion};
      },
    });
    const retained = result.rows.some(row=>row.requirement==="Java" && row.status==="missing");
    return {label,passed:result.mode===expected && retained &&
      result.rows.some(row=>row.requirement==="React" && row.status==="supported") &&
      !result.rows.some(row=>row.requirement==="Java" && row.status==="supported")};
  }));
}
