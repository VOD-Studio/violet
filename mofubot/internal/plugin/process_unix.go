//go:build unix

package plugin

import (
	"os/exec"
	"syscall"
)

// isolate 让插件拥有自己的进程组，停止时可以连同它启动的子进程一起结束。
func isolate(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true} }

func kill(cmd *exec.Cmd) { _ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
