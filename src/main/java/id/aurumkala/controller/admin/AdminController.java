package id.aurumkala.controller.admin;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;

@Controller
@RequestMapping("/admin")
public class AdminController {

    @GetMapping({"", "/", "/home"})
    String adminHome() {
        return "redirect:/admin/harga-emas";
    }

    @GetMapping("/harga-emas")
    String officialGoldDashboard() {
        return "html/admin/harga-emas";
    }
}
