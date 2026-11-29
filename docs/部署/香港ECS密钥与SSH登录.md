# 香港 ECS 密钥与 SSH 登录

这份手册用于从 Mac 登录造物 Studio 的香港演示服务器。服务器开通后，用 SSH 部署和维护项目。网站上线后，同事通过浏览器访问 `https://zaowustudio.cn`，使用造物 Studio 的账号登录。

## 1. 认清这对密钥

| 名称或文件 | 用途 |
| --- | --- |
| `zaowustudio-hk-demo` | 已导入阿里云中国香港地域。在 ECS 购买页选择这个名称，开通时会把公钥配置到实例上。 |
| `~/.ssh/studio-hk.pem.pub` | Mac 上的公钥文件。阿里云保存的是这个文件对应的公钥。 |
| `~/.ssh/studio-hk.pem` | Mac 上的私钥文件。SSH 登录时由 Mac 读取。权限为 `600`，当前未设置口令，请存放在自己的设备上。 |

部署和上传文件时都使用同一个私钥文件。请把它保存在 Mac 或加密备份中，避免通过聊天发送或放进项目仓库。阿里云控制台导入的是 `.pub` 公钥。

[阿里云香港密钥对列表](https://ecs.console.aliyun.com/keyPair/region/cn-hongkong)

## 2. 开通后准备登录

1. 在 ECS 实例列表切到「中国香港」。等实例显示「运行中」，从实例详情记下**公网 IPv4**。 [ECS 实例列表](https://ecs.console.aliyun.com/server/region:cn-hongkong)
2. 在实例详情打开关联的安全组，检查入方向规则。允许 `TCP 22`，授权来源填 **Mac 当前网络的公网出口 IPv4 加 `/32`**。公网出口 IP 是安全组的来源，ECS 公网 IP 是 SSH 的目标。换网络后如果出口 IP 变了，更新这条规则。 [阿里云安全组说明](https://help.aliyun.com/zh/ecs/user-guide/start-using-security-groups)
3. 记下下单时选的「登录名」。选购页当时选中的是 `root`。如果下单时改成了 `ecs-user`，连接时也用 `ecs-user`。 [阿里云 SSH 登录指南](https://help.aliyun.com/zh/ecs/user-guide/connect-to-a-linux-instance-by-using-an-ssh-key-pair)

## 3. 第一次从 Mac 登录

打开 Mac 的「终端」。把 `203.0.113.10` 换成实例的公网 IPv4，把 `root` 换成你在第 2 节记下的登录名，再运行以下命令。

```bash
ECS_IP=203.0.113.10
ECS_USER=root
ECS_KEY="$HOME/.ssh/studio-hk.pem"
ssh -o IdentitiesOnly=yes -i "$ECS_KEY" "$ECS_USER@$ECS_IP"
```

首次连接时，终端通常会显示服务器的主机指纹。先保留这个提示。在 ECS 实例列表找到你的实例，从操作菜单打开「获取实例系统日志」，搜索 `BEGIN SSH HOST KEY FINGERPRINTS`。比较同一算法的 `SHA256:...` 值。指纹一致后，在 Mac 的 SSH 提示里输入 `yes`。 [阿里云 SSH 登录指南](https://help.aliyun.com/zh/ecs/user-guide/connect-to-a-linux-instance-by-using-an-ssh-key-pair)

如果实例系统日志里找不到指纹，在 ECS 实例详情打开「远程连接 → Workbench → 免密连接」，输入实例登录名。实例需要处于运行中、健康状态正常，使用 RAM 子账号时还需要相应权限。在 Workbench 的**服务器终端**执行下方命令，查找与 Mac 提示使用同一算法的指纹。 [Workbench 登录指南](https://help.aliyun.com/zh/ecs/user-guide/connect-to-a-linux-instance-by-using-a-password-or-key)

```bash
for key_file in /etc/ssh/ssh_host_*_key.pub; do
  ssh-keygen -lf "$key_file"
done
```

指纹不一致时，按 `Ctrl+C` 取消连接，再核对实例和公网 IP。

登录成功后，在 SSH 会话里运行 `whoami` 和 `hostname`，确认账号和服务器。执行 `exit` 返回 Mac。以后登录继续使用同一条 SSH 命令。新开的终端需要重新设置前面三个变量。

## 4. 登录失败时

| 提示 | 从哪里查 |
| --- | --- |
| `Connection timed out` | 在 ECS 控制台核对实例是否在运行、命令里的地址是否为实例公网 IP，以及安全组 `TCP 22` 是否允许 Mac 当前出口 IP。 |
| `Identity file ... not accessible` | 核对本机路径 `~/.ssh/studio-hk.pem` 和文件是否存在。 |
| `UNPROTECTED PRIVATE KEY FILE` | 在 Mac 终端执行 `chmod 600 ~/.ssh/studio-hk.pem`，再尝试连接。 |
| `Permission denied (publickey)` | 核对登录名、实例使用的密钥对名称，以及命令里 `-i` 指向的私钥路径。 |
| `REMOTE HOST IDENTIFICATION HAS CHANGED` | 通过 ECS 控制台确认实例是否重装或更换，并按第 3 节核对新的主机指纹。确认无误后，在 Mac 终端用 `ssh-keygen -R "$ECS_IP"` 清除该 IP 的旧记录，再连接并重新核对指纹。 |

如果私钥丢失，可以在 Mac 上生成新密钥对，将新公钥导入中国香港地域，再在 ECS 控制台给实例换绑。控制台换绑需要重启实例，安排在演示之外的时间。重启后用新私钥验证登录。如果 Workbench 免密连接仍可用，也可以在实例里手动添加新公钥，验证新私钥能登录后再移除旧公钥。 [阿里云密钥对管理](https://help.aliyun.com/zh/ecs/user-guide/instance-logon-credential-management)

## 5. 登录后的部署

确认能登录后，回到部署手册第 4 步，在服务器安装 Docker。然后另开一个 Mac 终端，用同一个私钥通过 `scp` 上传项目。启动容器并通过健康检查后，再给 `zaowustudio.cn` 配置 DNS 解析和 HTTPS。 [继续安装 Docker 并上传代码](阿里云香港演示部署.md#4-安装-docker-并上传代码)
