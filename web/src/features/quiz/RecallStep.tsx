import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { STEP_BODY_CLASS, type Failure } from "./quiz-flow";

/**
 * 自测第一步：不看讲解，先把还记得的写下来（检索比重读有效）。
 * 存不上时保留输入，给「重试」与「先做题」两条路。
 */
export function RecallStep(props: {
  value: string;
  saving: boolean;
  failure: Failure | null;
  onChange: (value: string) => void;
  onSkip: () => void;
  onSubmit: () => void;
}) {
  const { value, saving, failure, onChange, onSkip, onSubmit } = props;

  return (
    <>
      <div className={STEP_BODY_CLASS}>
        <p className="text-sm leading-relaxed text-muted-foreground">
          不看讲解，写下你还记得的内容。写完再往下，能看到自己漏在哪。
        </p>
        <div className="flex flex-col gap-2">
          <Label htmlFor="quiz-recall" className="text-xs text-muted-foreground">
            自由回忆
          </Label>
          <Textarea
            id="quiz-recall"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder="例如：三种遍历的区别是……根什么时候访问……"
            rows={6}
            className="min-h-32"
            disabled={saving}
            autoFocus
          />
        </div>
        {failure ? (
          <Alert variant="destructive">
            <AlertTitle>{failure.title}</AlertTitle>
            <AlertDescription>
              {failure.detail}。回忆没有存上，写的内容还在，可以再试一次，或者先做题。
            </AlertDescription>
          </Alert>
        ) : null}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onSkip} disabled={saving}>
          {failure ? "先做题" : "跳过"}
        </Button>
        <Button onClick={onSubmit} disabled={saving}>
          {saving ? "记下…" : "写完了"}
        </Button>
      </DialogFooter>
    </>
  );
}
