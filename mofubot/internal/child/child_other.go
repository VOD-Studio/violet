//go:build !unix

package child

import "os/exec"

// Isolate 在这个系统上不起作用。
func Isolate(*exec.Cmd) {}

// Kill 结束程序，不包括它启动的子进程。
func Kill(cmd *exec.Cmd) { _ = cmd.Process.Kill() }
