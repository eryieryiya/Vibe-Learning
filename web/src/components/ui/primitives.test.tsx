import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Card", () => {
  it("渲染标题、描述、内容与页脚", () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle>今日复盘</CardTitle>
          <CardDescription>3 个薄弱点待巩固</CardDescription>
        </CardHeader>
        <CardContent>正文</CardContent>
        <CardFooter>
          <Button>开始复盘</Button>
        </CardFooter>
      </Card>,
    );

    expect(screen.getByText("今日复盘")).toBeInTheDocument();
    expect(screen.getByText("3 个薄弱点待巩固")).toBeInTheDocument();
    expect(screen.getByText("正文")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "开始复盘" })).toBeInTheDocument();
  });
});

describe("Switch", () => {
  it("点击切换开关状态", async () => {
    const user = userEvent.setup();
    render(<Switch aria-label="深色主题" />);

    const toggle = screen.getByRole("switch", { name: "深色主题" });
    expect(toggle).toHaveAttribute("aria-checked", "false");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
  });

  it("受控时不自行改变状态", async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Switch aria-label="自动复盘" checked={false} onCheckedChange={onCheckedChange} />);

    const toggle = screen.getByRole("switch", { name: "自动复盘" });
    await user.click(toggle);

    expect(onCheckedChange).toHaveBeenCalledWith(true);
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });
});

describe("Checkbox", () => {
  it("点击后选中", async () => {
    const user = userEvent.setup();
    render(<Checkbox aria-label="已掌握" />);

    const checkbox = screen.getByRole("checkbox", { name: "已掌握" });
    expect(checkbox).toHaveAttribute("aria-checked", "false");

    await user.click(checkbox);
    expect(checkbox).toHaveAttribute("aria-checked", "true");
  });

  it("半选状态暴露 aria-checked=mixed", () => {
    render(<Checkbox aria-label="全选" checked="indeterminate" />);

    expect(screen.getByRole("checkbox", { name: "全选" })).toHaveAttribute("aria-checked", "mixed");
  });
});

describe("RadioGroup", () => {
  it("点击切换选项", async () => {
    const user = userEvent.setup();
    render(
      <RadioGroup defaultValue="self" aria-label="评分方式">
        <RadioGroupItem value="self" aria-label="自评" />
        <RadioGroupItem value="model" aria-label="模型评分" />
      </RadioGroup>,
    );

    const group = screen.getByRole("radiogroup", { name: "评分方式" });
    const self = within(group).getByRole("radio", { name: "自评" });
    const model = within(group).getByRole("radio", { name: "模型评分" });
    expect(self).toHaveAttribute("aria-checked", "true");

    await user.click(model);
    expect(model).toHaveAttribute("aria-checked", "true");
    expect(self).toHaveAttribute("aria-checked", "false");
  });

  it("方向键移动焦点并选中", async () => {
    const user = userEvent.setup();
    render(
      <RadioGroup defaultValue="self" aria-label="评分方式">
        <RadioGroupItem value="self" aria-label="自评" />
        <RadioGroupItem value="model" aria-label="模型评分" />
      </RadioGroup>,
    );

    await user.tab();
    expect(screen.getByRole("radio", { name: "自评" })).toHaveFocus();

    // 按住再松开：Radix 的焦点移动在 setTimeout 里，userEvent 的 {ArrowDown} 会把 keydown / keyup 连发，
    // 松开时焦点还没移过去，方向键选中就不生效
    await user.keyboard("{ArrowDown>}{/ArrowDown}");
    expect(screen.getByRole("radio", { name: "模型评分" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "自评" })).toHaveAttribute("aria-checked", "false");
  });
});

describe("Progress", () => {
  it("暴露 progressbar 语义，指示条按比例位移", () => {
    const { container } = render(<Progress value={40} aria-label="掌握度" />);

    const bar = screen.getByRole("progressbar", { name: "掌握度" });
    expect(bar).toHaveAttribute("aria-valuenow", "40");
    expect(bar).toHaveAttribute("aria-valuemax", "100");
    expect(bar).toHaveAttribute("data-state", "loading");
    expect(container.querySelector('[data-slot="progress-indicator"]')).toHaveAttribute(
      "style",
      expect.stringContaining("translateX(-60%)"),
    );
  });

  it("不传 value 时是不确定进度", () => {
    render(<Progress aria-label="生成中" />);

    const bar = screen.getByRole("progressbar", { name: "生成中" });
    expect(bar).toHaveAttribute("data-state", "indeterminate");
    expect(bar).not.toHaveAttribute("aria-valuenow");
  });
});

describe("Label", () => {
  it("通过 htmlFor 关联控件", () => {
    render(
      <>
        <Label htmlFor="model">模型</Label>
        <input id="model" />
      </>,
    );

    expect(screen.getByLabelText("模型")).toBeInTheDocument();
  });
});

describe("Separator", () => {
  it("默认是装饰性分隔线（role=none）", () => {
    const { container } = render(<Separator />);

    expect(screen.queryByRole("separator")).toBeNull();
    expect(container.querySelector('[data-slot="separator"]')).toHaveAttribute(
      "data-orientation",
      "horizontal",
    );
  });

  it("decorative={false} 时带分隔线语义与方向", () => {
    render(<Separator decorative={false} orientation="vertical" />);

    expect(screen.getByRole("separator")).toHaveAttribute("aria-orientation", "vertical");
  });
});

describe("Alert", () => {
  it("渲染标题与描述", () => {
    render(
      <Alert>
        <AlertTitle>已保存</AlertTitle>
        <AlertDescription>设置立即生效</AlertDescription>
      </Alert>,
    );

    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("已保存")).toBeInTheDocument();
    expect(within(alert).getByText("设置立即生效")).toBeInTheDocument();
    expect(alert).not.toHaveClass("text-destructive");
  });

  it("destructive 变体换成破坏色", () => {
    render(
      <Alert variant="destructive">
        <AlertTitle>保存失败</AlertTitle>
        <AlertDescription>请检查模型配置</AlertDescription>
      </Alert>,
    );

    expect(screen.getByRole("alert")).toHaveClass("text-destructive");
  });
});

describe("Avatar", () => {
  it("图片没加载出来时显示回退文字", () => {
    render(
      <Avatar>
        <AvatarImage src="/avatar.png" alt="头像" />
        <AvatarFallback>SK</AvatarFallback>
      </Avatar>,
    );

    expect(screen.getByText("SK")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("图片加载成功后渲染 img，回退文字消失", () => {
    // jsdom 不加载图片：把 window.Image 换成「已完成加载」的替身
    class LoadedImage {
      complete = true;
      naturalWidth = 64;
      referrerPolicy = "";
      crossOrigin: string | null = null;
      src = "";
      addEventListener() {}
      removeEventListener() {}
    }
    vi.stubGlobal("Image", LoadedImage);

    render(
      <Avatar>
        <AvatarImage src="/avatar.png" alt="头像" />
        <AvatarFallback>SK</AvatarFallback>
      </Avatar>,
    );

    expect(screen.getByRole("img", { name: "头像" })).toHaveAttribute("src", "/avatar.png");
    expect(screen.queryByText("SK")).toBeNull();
  });
});

describe("Collapsible", () => {
  it("点击触发器展开与收起内容", async () => {
    const user = userEvent.setup();
    render(
      <Collapsible>
        <CollapsibleTrigger>更多</CollapsibleTrigger>
        <CollapsibleContent>折叠内容</CollapsibleContent>
      </Collapsible>,
    );

    const trigger = screen.getByRole("button", { name: "更多" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("折叠内容")).toBeNull();

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("折叠内容")).toBeVisible();

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("折叠内容")).toBeNull();
  });
});

describe("Popover", () => {
  it("点击触发器打开浮层，再点一次关闭", async () => {
    const user = userEvent.setup();
    render(
      <Popover>
        <PopoverTrigger>打开</PopoverTrigger>
        <PopoverContent>弹出内容</PopoverContent>
      </Popover>,
    );

    const trigger = screen.getByRole("button", { name: "打开" });
    expect(screen.queryByText("弹出内容")).toBeNull();

    await user.click(trigger);
    expect(await screen.findByRole("dialog")).toHaveTextContent("弹出内容");

    await user.click(trigger);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("PopoverAnchor 渲染定位锚点", () => {
    render(
      <Popover open>
        <PopoverAnchor data-testid="anchor" />
        <PopoverContent>锚定内容</PopoverContent>
      </Popover>,
    );

    expect(screen.getByTestId("anchor")).toBeInTheDocument();
    expect(screen.getByText("锚定内容")).toBeInTheDocument();
  });
});

function ControlledSelect({ onValueChange }: { onValueChange: (value: string) => void }) {
  const [value, setValue] = useState("gpt");
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onValueChange(next);
      }}
    >
      <SelectTrigger aria-label="模型">
        <SelectValue placeholder="选择模型" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>本地模型</SelectLabel>
          <SelectItem value="gpt">GPT</SelectItem>
          <SelectSeparator />
          <SelectItem value="qwen">Qwen</SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

describe("Select", () => {
  it("打开列表、选择选项，受控 value 跟着变", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<ControlledSelect onValueChange={onValueChange} />);

    const trigger = screen.getByRole("combobox", { name: "模型" });
    expect(trigger).toHaveTextContent("GPT");
    expect(screen.queryByRole("listbox")).toBeNull();

    await user.click(trigger);
    const listbox = await screen.findByRole("listbox");
    expect(within(listbox).getByText("本地模型")).toBeInTheDocument();
    expect(listbox.querySelector('[data-slot="select-separator"]')).toBeInTheDocument();

    await user.click(within(listbox).getByRole("option", { name: "Qwen" }));

    expect(onValueChange).toHaveBeenCalledWith("qwen");
    expect(trigger).toHaveTextContent("Qwen");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });

  it("未选择时显示占位文字", () => {
    render(
      <Select>
        <SelectTrigger aria-label="模型">
          <SelectValue placeholder="选择模型" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="gpt">GPT</SelectItem>
        </SelectContent>
      </Select>,
    );

    const trigger = screen.getByRole("combobox", { name: "模型" });
    expect(trigger).toHaveTextContent("选择模型");
    expect(trigger).toHaveAttribute("data-placeholder");
  });
});

describe("AlertDialog", () => {
  it("确认弹窗：打开后焦点在取消按钮，确认触发回调并关闭", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <AlertDialog>
        <AlertDialogTrigger>删除</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除话题？</AlertDialogTitle>
            <AlertDialogDescription>删除后无法恢复。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={onConfirm}>确认删除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );

    expect(screen.queryByRole("alertdialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "删除" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("删除话题？")).toBeVisible();
    expect(within(dialog).getByText("删除后无法恢复。")).toBeVisible();
    expect(document.querySelector('[data-slot="alert-dialog-overlay"]')).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "取消" })).toHaveFocus();

    await user.click(within(dialog).getByRole("button", { name: "确认删除" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("取消按钮直接关闭弹窗", async () => {
    const user = userEvent.setup();
    render(
      <AlertDialog>
        <AlertDialogTrigger>清空</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>清空笔记？</AlertDialogTitle>
            <AlertDialogDescription>所有笔记会被移除。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );

    await user.click(screen.getByRole("button", { name: "清空" }));
    const dialog = await screen.findByRole("alertdialog");

    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });
});

describe("Tooltip", () => {
  it("悬停显示提示", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger>掌握度</TooltipTrigger>
          <TooltipContent>五色表示掌握程度</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );

    const trigger = screen.getByRole("button", { name: "掌握度" });
    expect(screen.queryByRole("tooltip")).toBeNull();

    await user.hover(trigger);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("五色表示掌握程度");
    expect(trigger).toHaveAttribute("aria-describedby", screen.getByRole("tooltip").id);
  });
});
