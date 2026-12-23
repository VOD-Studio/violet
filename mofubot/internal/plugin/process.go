package plugin

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/child"
	"github.com/VOD-Studio/mofubot/internal/rpc"
	"github.com/VOD-Studio/mofubot/sdk/plugin"
)

const (
	initTimeout = 20 * time.Second
	stopGrace   = 3 * time.Second
	logLines    = 200
)

// process 是一个正在运行的插件进程。
type process struct {
	conn *rpc.Conn
	caps plugin.Capabilities
	cmd  *exec.Cmd
	in   io.Closer
	done chan struct{}
	err  error
}

// launch 启动插件并完成初始化。
func launch(ctx context.Context, dir string, m *plugin.Manifest, params plugin.InitializeParams, stderr io.Writer, h rpc.Handler) (*process, error) {
	if err := os.MkdirAll(params.DataDir, 0o700); err != nil {
		return nil, err
	}
	args := command(m)
	program := args[0]
	if strings.HasPrefix(program, "./") {
		program = filepath.Join(dir, program)
	}
	cmd := exec.Command(program, args[1:]...) // #nosec G204 -- 安装插件即信任它的程序，只有管理员可以安装
	cmd.Dir = dir
	cmd.Env = child.Environ(params.DataDir)
	cmd.Stderr = stderr
	// 子进程可能继承标准错误而不退出，不能让 Wait 一直等待。
	cmd.WaitDelay = time.Second
	child.Isolate(cmd)
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("启动失败: %w", err)
	}
	p := &process{conn: rpc.New(out, in, h), cmd: cmd, in: in, done: make(chan struct{})}
	go func() {
		defer close(p.done)
		readErr := p.conn.Run(context.WithoutCancel(ctx))
		// 输出关闭后进程可能仍在运行，留着它会占用资源并与重启后的进程冲突。
		timer := time.AfterFunc(stopGrace, func() { child.Kill(cmd) })
		if readErr != nil {
			child.Kill(cmd)
		}
		p.err = cmd.Wait()
		timer.Stop()
		// 主进程退出后清理它留下的子进程。
		child.Kill(cmd)
		if readErr != nil {
			p.err = readErr
		}
	}()
	initCtx, cancel := context.WithTimeout(ctx, initTimeout)
	defer cancel()
	if err := p.conn.Call(initCtx, plugin.MethodInitialize, params, &p.caps); err != nil {
		p.stop()
		if initCtx.Err() != nil && ctx.Err() == nil {
			return nil, fmt.Errorf("初始化超过 %s 没有完成", initTimeout)
		}
		if errors.Is(err, rpc.ErrClosed) {
			return nil, fmt.Errorf("启动后立即退出（%v），原因见日志", p.err)
		}
		return nil, fmt.Errorf("初始化失败: %w", err)
	}
	if err := validateCapabilities(&p.caps); err != nil {
		p.stop()
		return nil, err
	}
	return p, nil
}

// stop 先关闭输入让插件自行退出，超时后强制结束。
func (p *process) stop() {
	_ = p.in.Close()
	select {
	case <-p.done:
	case <-time.After(stopGrace):
		child.Kill(p.cmd)
		<-p.done
	}
}
