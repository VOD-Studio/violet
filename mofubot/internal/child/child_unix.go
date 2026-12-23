//go:build unix

package child

import (
	"os/exec"
	"syscall"
)

// Isolate 让程序拥有自己的进程组，停止时可以连同它启动的子进程一起结束。
func Isolate(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true} }

// Kill 结束整个进程组，只能用于调用过 Isolate 的程序。
func Kill(cmd *exec.Cmd) { _ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
